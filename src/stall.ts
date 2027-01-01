// Pure stall rules: facts about watched tasks in, signals and "what to do once" out. No host calls here.

export const MIN = 60_000;
export const ORCA_CAP_MS = 4 * 60 * MIN;

export type SignalKind = 'idle' | 'unblocked' | 'run_failed';
export interface WatchConfig { watchedFeatures: string[]; idleMinutes: number; escalateMinutes: number; checkMinutes: number; wakeAgentIds: string[] }

export interface CommentLite { body: string; createdAt: number | null; authorAgentId?: string | null }
export interface RunLite { status: string; createdAt: number | null; startedAt: number | null; finishedAt: number | null }
export interface TaskFacts {
  status: string;
  updatedAt: number | null;
  createdAt: number | null;
  blockers: { identifier: string | null; status: string; completedAt: number | null }[];
  hasOpenChildren: boolean;
  comments: CommentLite[];
  runs: RunLite[];
}
export interface Signal { kind: SignalKind; since: number; detail: string }

/** What was already said and done about one stalled task+signal. */
export interface Mark { firstSeenAt: number; commentedAt: number | null; pingedAt: number | null; escalatedAt: number | null; clearedAt?: number | null }
/** A stall that clears and comes back within this time keeps its mark, so a nudge followed by a short run cannot restart the escalation clock. */
export const MARK_GRACE_MS = 120 * MIN;
const NUDGE_UPDATE_MS = 15_000;

export function parseConfig(raw: unknown): WatchConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))] : []);
  const minutes = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? v : d);
  return {
    watchedFeatures: strings(r.watchedFeatures),
    idleMinutes: minutes(r.idleMinutes, 30),
    escalateMinutes: minutes(r.escalateMinutes, 60),
    checkMinutes: minutes(r.checkMinutes, 10),
    wakeAgentIds: strings(r.wakeAgentIds),
  };
}

export const isClosed = (status: string) => status === 'done' || status === 'cancelled';
const ACTIVE_RUN = new Set(['queued', 'running']);
const FAILED_RUN = new Set(['failed', 'cancelled', 'timed_out']);
const latest = (...times: (number | null)[]) => times.reduce<number>((a, t) => (t != null && t > a ? t : a), 0);

const LAUNCHED = '**Orca worker launched**';
const ENDED = ['**Orca worker finished**', '**Orca worker needs attention**', '**Orca worker closed or not found**', '**Orca worker produced no result**'];
const sessions = (body: string) => [...body.matchAll(/session `([^`]+)`/g)].map((m) => m[1]!);
const worktreeOf = (body: string) => /Worktree(?: watched)?: `([^`]+)`/.exec(body)?.[1] ?? null;

/** True while an Orca "launched" comment younger than 4 h has no later end comment for the same session or worktree. */
export function orcaWorkerActive(comments: CommentLite[], now: number): boolean {
  const ends = comments.filter((c) => ENDED.some((h) => c.body.startsWith(h)));
  return comments.some((l) => {
    if (!l.body.startsWith(LAUNCHED) || l.createdAt == null || now - l.createdAt >= ORCA_CAP_MS) return false;
    const ids = sessions(l.body); const tree = worktreeOf(l.body);
    return !ends.some((e) => (e.createdAt ?? 0) >= l.createdAt!
      && ((!ids.length && !tree) || sessions(e.body).some((s) => ids.includes(s)) || (!!tree && worktreeOf(e.body) === tree)));
  });
}

/** `nudgers` are the agents the watch wakes: their comments on a task are follow-ups, not progress. */
export function computeSignals(t: TaskFacts, idleMs: number, now: number, nudgers: ReadonlySet<string> = new Set()): Signal[] {
  if (isClosed(t.status) || t.status === 'backlog') return [];
  if (t.runs.some((r) => ACTIVE_RUN.has(r.status))) return [];
  const out: Signal[] = [];
  const worker = orcaWorkerActive(t.comments, now);
  const waiting = t.blockers.some((b) => !isClosed(b.status));

  if ((t.status === 'todo' || t.status === 'in_progress' || t.status === 'in_review') && !worker && !waiting && !t.hasOpenChildren) {
    const nudge = (c: CommentLite) => !!c.authorAgentId && nudgers.has(c.authorAgentId);
    const nudgeTimes = t.comments.filter(nudge).map((c) => c.createdAt ?? 0);
    const updated = t.updatedAt != null && nudgeTimes.some((n) => t.updatedAt! >= n && t.updatedAt! - n <= NUDGE_UPDATE_MS) ? null : t.updatedAt;
    const moved = latest(updated, t.createdAt, ...t.comments.filter((c) => !nudge(c)).map((c) => c.createdAt), ...t.runs.flatMap((r) => [r.createdAt, r.startedAt, r.finishedAt]));
    if (moved > 0 && now - moved >= idleMs) out.push({ kind: 'idle', since: moved, detail: `${t.status}, no run/worker/comment` });
  }

  if (t.status === 'blocked' && !worker && t.blockers.length > 0 && !waiting) {
    const since = latest(t.updatedAt, ...t.blockers.map((b) => b.completedAt)) || now;
    out.push({ kind: 'unblocked', since, detail: `every blocker is finished: ${t.blockers.map((b) => `${b.identifier ?? 'task'} ${b.status}`).join(', ')}` });
  }

  const last = t.runs.reduce<RunLite | null>((a, r) => (!a || (r.createdAt ?? 0) > (a.createdAt ?? 0) ? r : a), null);
  if (last && FAILED_RUN.has(last.status)) out.push({ kind: 'run_failed', since: last.finishedAt ?? last.createdAt ?? now, detail: `last run ${last.status.replace('_', ' ')}, no newer run, ${t.status}` });
  // TODO S4: a PR verdict check needs pull request access, which the plugin does not have.
  return out;
}

export const markKey = (featureId: string, taskId: string, kind: SignalKind) => `${featureId}|${taskId}|${kind}`;

/**
 * Next dedupe state for one feature. Marks of current signals stay, new ones start empty, cleared ones are dropped.
 * `keep` names tasks that could not be read this time: their marks are left as they are.
 */
export function nextMarks(prev: Record<string, Mark>, featureId: string, current: string[], keep: Set<string>, now: number): Record<string, Mark> {
  const out: Record<string, Mark> = {};
  for (const [k, m] of Object.entries(prev)) {
    const [f, task] = k.split('|');
    if (f !== featureId || keep.has(task!)) out[k] = m;
    else if (!current.includes(k)) {
      const clearedAt = m.clearedAt ?? now;
      if (now - clearedAt < MARK_GRACE_MS) out[k] = { ...m, clearedAt };
    }
  }
  for (const k of current) out[k] = prev[k] ? { ...prev[k]!, clearedAt: null } : { firstSeenAt: now, commentedAt: null, pingedAt: null, escalatedAt: null };
  return out;
}

export const needsComment = (m: Mark) => m.commentedAt == null;
export const needsWake = (m: Mark) => m.commentedAt != null && m.pingedAt == null;
/** Counted from the CEO ping; from the comment when the CEO could not be woken at all. */
export function needsEscalation(m: Mark, escalateMs: number, now: number): boolean {
  const from = m.pingedAt ?? m.commentedAt;
  return m.escalatedAt == null && from != null && now - from >= escalateMs;
}

export function spanText(ms: number): string {
  const min = Math.max(0, Math.floor(ms / MIN));
  if (min < 120) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h ${min % 60} min`;
  return `${Math.floor(min / 1440)} d`;
}
export const utcText = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export interface StallLine { identifier: string; owner: string; signal: Signal }
export function lineText({ identifier, owner, signal }: StallLine, now: number): string {
  const head = signal.kind === 'idle' ? 'idle' : signal.kind === 'unblocked' ? 'still blocked for' : 'run failed';
  const span = `${spanText(now - signal.since)}${signal.kind === 'run_failed' ? ' ago' : ''}`;
  return `${identifier} ${head} ${span} (${signal.detail}). Owner: ${owner}.`;
}
export function commentText(title: string, lines: StallLine[], now: number): string {
  const head = `**${title}** (automated, ${utcText(now)})`;
  return lines.length === 1 ? `${head}: ${lineText(lines[0]!, now)}` : [`${head}:`, ...lines.map((l) => `- ${lineText(l, now)}`)].join('\n');
}
