// The stall watch run: read watched features through small ports, apply the rules, then speak up once per stall.
import {
  commentText, computeSignals, isClosed, lineText, markKey, MIN, needsComment, needsEscalation, needsWake, nextMarks,
  type Mark, type Signal, type StallLine, type TaskFacts, type WatchConfig,
} from './stall.ts';
import { toIssue } from './data.ts';

type Raw = Record<string, any>;

export interface WatchTask { id: string; identifier: string | null; title: string; status: string; owner: string; signals: (Signal & { pingedAt: number | null; escalatedAt: number | null })[]; error?: string }
export interface WatchFeature { ref: string; id: string | null; identifier: string | null; title: string; status: string; projectId: string | null; tasks: WatchTask[]; error?: string }
export interface WatchState { checkedAt: number | null; marks: Record<string, Mark>; features: WatchFeature[]; lastWakeError?: { at: number; agentId: string; error: string } | null }
export interface BoardCard { idempotencyKey: string; title: string; prompt: string; details: string }

export interface WatchPorts {
  getIssue(companyId: string, ref: string): Promise<Raw | null>;
  subtree(companyId: string, rootId: string): Promise<{ issues: Raw[]; relations?: Record<string, { blockedBy: Raw[] }> }>;
  comments(companyId: string, issueId: string): Promise<Raw[]>;
  runs(companyId: string, issueId: string): Promise<Raw[]>;
  agents(companyId: string): Promise<Raw[]>;
  comment(companyId: string, issueId: string, body: string): Promise<void>;
  wake(companyId: string, agentId: string, prompt: string, reason: string): Promise<void>;
  card(companyId: string, issueId: string, card: BoardCard): Promise<void>;
  load(companyId: string): Promise<WatchState | null>;
  save(companyId: string, state: WatchState): Promise<void>;
  warn(message: string, meta?: Record<string, unknown>): void;
  now(): number;
}

const ms = (v: unknown): number | null => {
  const t = v == null ? NaN : v instanceof Date ? v.getTime() : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
};
const errorText = (e: unknown) => String(e instanceof Error ? e.message : e).slice(0, 200);

interface Found { task: WatchTask; signals: Signal[] }

async function readTasks(p: WatchPorts, companyId: string, rootId: string, names: Map<string, string>, idleMs: number, nudgers: ReadonlySet<string>): Promise<Found[]> {
  const tree = await p.subtree(companyId, rootId);
  const issues = tree.issues.filter((r) => !r.hiddenAt).map(toIssue).filter((i) => i.id !== rootId);
  const byId = new Map(issues.map((i) => [i.id, i]));
  const parents = new Set(issues.filter((i) => !isClosed(i.status)).map((i) => i.parentId));
  const out: Found[] = [];
  for (const i of issues) {
    if (isClosed(i.status)) continue;
    const owner = i.assigneeAgentId ? names.get(i.assigneeAgentId) ?? 'an agent' : i.assigneeUserId ? 'Board user' : 'unassigned';
    const task: WatchTask = { id: i.id, identifier: i.identifier, title: i.title, status: i.status, owner, signals: [] };
    let signals: Signal[] = [];
    if (i.status !== 'backlog') {
      try {
        const [comments, runs] = await Promise.all([p.comments(companyId, i.id), p.runs(companyId, i.id)]);
        const facts: TaskFacts = {
          status: i.status, updatedAt: i.updatedAt, createdAt: i.createdAt, hasOpenChildren: parents.has(i.id),
          blockers: (tree.relations?.[i.id]?.blockedBy ?? []).map((b) => ({ identifier: b.identifier ?? null, status: String(b.status), completedAt: byId.get(String(b.id))?.completedAt ?? null })),
          comments: comments.filter((c) => !c.deletedAt).map((c) => ({ body: String(c.body ?? ''), createdAt: ms(c.createdAt), authorAgentId: c.authorAgentId ? String(c.authorAgentId) : null })),
          runs: runs.map((r) => ({ status: String(r.status), createdAt: ms(r.createdAt), startedAt: ms(r.startedAt), finishedAt: ms(r.finishedAt) })),
        };
        signals = computeSignals(facts, idleMs, p.now(), nudgers);
      } catch (e) {
        task.error = errorText(e);
        p.warn('stall watch could not read a task', { task: i.identifier, error: task.error });
      }
    }
    out.push({ task, signals });
  }
  return out;
}

async function wakeTargets(p: WatchPorts, cfg: WatchConfig, agents: Raw[]): Promise<string[]> {
  if (cfg.wakeAgentIds.length) return cfg.wakeAgentIds;
  const live = agents.filter((a) => a.status !== 'terminated');
  const ceo = live.find((a) => String(a.role ?? '').toLowerCase() === 'ceo') ?? live.find((a) => /^(ceo|chief executive)/i.test(String(a.name ?? '')) || /^(ceo|chief executive)/i.test(String(a.title ?? '')));
  return ceo ? [String(ceo.id)] : [];
}

/** Comment, wake and escalate for one feature. State is saved after each step so a later failure never repeats an earlier one. */
async function act(p: WatchPorts, companyId: string, cfg: WatchConfig, agents: Raw[], state: WatchState, feature: WatchFeature, found: Found[]): Promise<void> {
  const rootId = feature.id!;
  const name = feature.identifier ?? feature.title;
  const pick = (want: (m: Mark) => boolean) => {
    const lines: StallLine[] = []; const marks: Mark[] = []; const keys: string[] = [];
    for (const f of found) for (const signal of f.signals) {
      const key = markKey(rootId, f.task.id, signal.kind); const mark = state.marks[key];
      if (mark && want(mark)) { lines.push({ identifier: f.task.identifier ?? f.task.title, owner: f.task.owner, signal }); marks.push(mark); keys.push(key); }
    }
    return { lines, marks, keys };
  };

  const fresh = pick(needsComment);
  if (fresh.lines.length) {
    await p.comment(companyId, rootId, commentText('Stall watch', fresh.lines, p.now()));
    for (const m of fresh.marks) m.commentedAt = p.now();
    await p.save(companyId, state);
  }

  const asleep = pick(needsWake);
  if (asleep.lines.length) {
    const prompt = [
      `Stall watch on ${name} "${feature.title}": work has stalled. Find out why and get it moving (reassign, unblock or restart the owner).`,
      ...asleep.lines.map((l) => `- ${lineText(l, p.now())}`),
      `Answer with one comment on ${name} within ${cfg.escalateMinutes} minutes: what you did, or that these tasks are waiting on purpose and for what. That answer keeps it off the Board. If you and the Product Manager cannot resolve it, say so there and open a card for the Board yourself.`,
    ].join('\n');
    let woke = false;
    const targets = await wakeTargets(p, cfg, agents);
    if (!targets.length) state.lastWakeError = { at: p.now(), agentId: '', error: 'No agent to wake: set wakeAgentIds, or give the CEO the role ceo or the name CEO.' };
    for (const agentId of targets) {
      try { await p.wake(companyId, agentId, prompt, `Stall watch: ${name}`); woke = true; state.lastWakeError = null; } catch (e) { state.lastWakeError = { at: p.now(), agentId, error: errorText(e) }; p.warn('stall watch could not wake an agent', { agentId, error: errorText(e) }); }
    }
    if (woke) for (const m of asleep.marks) m.pingedAt = p.now();
    await p.save(companyId, state);
  }

  // The CEO answering on the parent after the ping means it is handled (the CEO raises a card itself if it cannot decide); the Board is asked only when nobody answered.
  let lastAnswer = 0;
  if (pick((m) => needsEscalation(m, cfg.escalateMinutes * MIN, p.now())).lines.length) {
    const nudgers = new Set(await wakeTargets(p, cfg, agents));
    try {
      for (const c of await p.comments(companyId, rootId)) if (!c.deletedAt && c.authorAgentId && nudgers.has(String(c.authorAgentId))) lastAnswer = Math.max(lastAnswer, ms(c.createdAt) ?? 0);
    } catch (e) { p.warn('stall watch could not read the parent comments', { error: errorText(e) }); }
  }
  const late = pick((m) => needsEscalation(m, cfg.escalateMinutes * MIN, p.now()) && !(m.pingedAt != null && lastAnswer > m.pingedAt - ANSWER_LEAD_MS));
  if (late.lines.length) {
    const ids = [...new Set(late.lines.map((l) => l.identifier))].join(', ');
    const pinged = late.marks.every((m) => m.pingedAt != null);
    const why = pinged ? `the CEO was pinged at least ${cfg.escalateMinutes} minutes ago` : 'the CEO could not be woken';
    const title = `Stall needs Board: ${ids}`.slice(0, 240);
    await p.card(companyId, rootId, {
      idempotencyKey: `stall-watch:${rootId}:${late.marks[0]!.firstSeenAt}:${late.keys[0]!.split('|').slice(1).join(':')}`.slice(0, 255),
      title,
      prompt: `${ids} under ${name} still stalled and ${why}. Will you step in?`.slice(0, 1000),
      details: late.lines.map((l) => `- ${lineText(l, p.now())}`).join('\n'),
    });
    for (const m of late.marks) m.escalatedAt = p.now();
    await p.save(companyId, state);
    await p.comment(companyId, rootId, `${commentText('Stall watch escalation', late.lines, p.now())}\n\nStill stalled and ${why}: a "${title}" card is on this task for the Board.`);
  }
}

/** A CEO status comment on the parent shortly before a ping already answers it (it was written while the watch was checking). */
const ANSWER_LEAD_MS = 15 * MIN;

/** One check of a company's watched features. Returns false when it is not yet time. */
export async function runStallCheck(p: WatchPorts, companyId: string, cfg: WatchConfig): Promise<boolean> {
  if (!cfg.watchedFeatures.length) return false;
  const prev = await p.load(companyId);
  const now = p.now();
  if (prev?.checkedAt != null && now - prev.checkedAt < cfg.checkMinutes * MIN - MIN / 2) return false;
  const agents = await p.agents(companyId);
  const names = new Map(agents.map((a) => [String(a.id), String(a.name)]));
  const nudgers = new Set(await wakeTargets(p, cfg, agents));
  const state: WatchState = { checkedAt: now, marks: { ...prev?.marks }, features: [...(prev?.features ?? [])] };
  const done: WatchFeature[] = []; const seen = new Set<string>();

  for (const ref of cfg.watchedFeatures) {
    const before = prev?.features.find((f) => f.ref === ref);
    let feature: WatchFeature; let found: Found[];
    try {
      const root = await p.getIssue(companyId, ref);
      if (!root) throw new Error('Task not found, or not readable by plugins');
      const id = String(root.id);
      if (seen.has(id)) continue;
      feature = { ref, id, identifier: root.identifier ?? null, title: String(root.title ?? ''), status: String(root.status), projectId: root.projectId ?? null, tasks: [] };
      found = isClosed(feature.status) ? [] : await readTasks(p, companyId, id, names, cfg.idleMinutes * MIN, nudgers);
      seen.add(id);
    } catch (e) {
      p.warn('stall watch could not read a feature', { ref, error: errorText(e) });
      if (before?.id) seen.add(before.id);
      done.push({ ...(before ?? { ref, id: null, identifier: null, title: ref, status: 'unknown', projectId: null, tasks: [] }), error: errorText(e) });
      continue;
    }

    const current = found.flatMap((f) => f.signals.map((s) => markKey(feature.id!, f.task.id, s.kind)));
    state.marks = nextMarks(state.marks, feature.id!, current, new Set(found.filter((f) => f.task.error).map((f) => f.task.id)), p.now());
    try {
      await act(p, companyId, cfg, agents, state, feature, found);
    } catch (e) {
      feature.error = errorText(e);
      p.warn('stall watch could not act on a feature', { ref, error: feature.error });
    }
    feature.tasks = found.map(({ task, signals }) => ({
      ...task,
      signals: signals.map((s) => { const m = state.marks[markKey(feature.id!, task.id, s.kind)]; return { ...s, pingedAt: m?.pingedAt ?? null, escalatedAt: m?.escalatedAt ?? null }; }),
    }));
    done.push(feature);
  }

  state.features = done;
  state.marks = Object.fromEntries(Object.entries(state.marks).filter(([k]) => seen.has(k.split('|')[0]!)));
  await p.save(companyId, state);
  return true;
}
