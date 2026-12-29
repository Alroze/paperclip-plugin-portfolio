// Pure view-model builders: issues in, management numbers out. No host calls here.

export const DAY = 86_400_000;
export const HOUR = 3_600_000;

export type Bucket = 'planned' | 'active' | 'blocked' | 'delivered' | 'cancelled';
export const BUCKETS: Bucket[] = ['planned', 'active', 'blocked', 'delivered', 'cancelled'];

export interface BlockerLite { id: string; identifier: string | null; title: string; status: string }

/** The few fields of a host issue the overview reads. Dates are ISO strings or epoch ms. */
export interface IssueLite {
  id: string;
  identifier: string | null;
  title: string;
  status: string;
  priority: string;
  parentId: string | null;
  assigneeAgentId: string | null;
  assigneeUserId: string | null;
  originKind: string | null;
  isChat: boolean;
  goalId: string | null;
  createdAt: number | null;
  startedAt: number | null;
  completedAt: number | null;
  cancelledAt: number | null;
  updatedAt: number | null;
  lastActivityAt: number | null;
  blockedSince: number | null;
  blockedBy: BlockerLite[] | null;
}

export interface ProjectLite {
  id: string;
  urlKey: string;
  name: string;
  description: string | null;
  status: string;
  targetDate: string | null;
  leadAgentId: string | null;
  goals: { id: string; title: string }[];
}

export interface OwnerView { kind: 'agent' | 'user'; name: string }
export interface Progress { done: number; total: number; pct: number | null }
export interface ChildRow { id: string; identifier: string | null; title: string; status: string; bucket: Bucket; owner: OwnerView | null; completedAt: number | null }
export interface FeatureView {
  id: string; identifier: string | null; title: string; status: string; bucket: Bucket; priority: string;
  owner: OwnerView | null; progress: Progress; createdAt: number | null; lastActivityAt: number | null; completedAt: number | null; cancelledAt: number | null;
  blocker: { identifier: string | null; title: string } | null; goal: string | null;
  children: ChildRow[]; childCount: number;
}
export interface Kpis {
  featuresTotal: number; planned: number; active: number; blocked: number; done: number; cancelled: number;
  percentComplete: number | null;
  doneLast7: number; doneLast30: number;
  medianCycleDays: number | null;
  oldestActive: { identifier: string | null; title: string; ageDays: number } | null;
}
export type RiskKind = 'blocked_long' | 'stale_active' | 'high_priority_open' | 'no_owner';
export interface RiskItem { kind: RiskKind; id: string; identifier: string | null; title: string; detail: string }
export interface RiskGroup { kind: RiskKind; label: string; count: number; items: RiskItem[] }
export interface TrendWeek { start: number; completed: number; created: number }
export interface DeliveredRow { id: string; identifier: string | null; title: string; completedAt: number; isFeature: boolean }
export interface OverviewModel {
  kpis: Kpis; features: FeatureView[]; risks: RiskGroup[]; trend: TrendWeek[]; recent: DeliveredRow[];
}

export const RISK_LABELS: Record<RiskKind, string> = {
  blocked_long: 'Blocked for more than 24 hours',
  stale_active: 'Active with no activity for 48 hours',
  high_priority_open: 'Critical or high priority and not finished',
  no_owner: 'Features with no owner',
};
const RISK_ITEM_CAP = 10;
const CHILD_CAP = 60;

export function bucketOf(status: string): Bucket {
  switch (status) {
    case 'in_progress': case 'in_review': return 'active';
    case 'blocked': return 'blocked';
    case 'done': return 'delivered';
    case 'cancelled': return 'cancelled';
    default: return 'planned'; // backlog, todo and anything new
  }
}

const SECRET_PATTERNS: RegExp[] = [
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{12,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S{6,}/gi,
  /\b[A-Fa-f0-9]{32,}\b/g,
  /\b[A-Za-z0-9+/_-]{40,}={0,2}/g,
];
/** Hides token-like strings and shortens long text; titles are the only free text the overview shows. */
export function redact(text: string, max = 200): string {
  let out = String(text ?? '');
  for (const re of SECRET_PATTERNS) out = out.replace(re, '[hidden]');
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

const WATCH_TITLE = /^keep work moving\b/i;
const CHAT_TITLE = /^chat with\b/i;
const ROUTINE_KINDS = new Set(['routine_execution', 'stale_active_run_evaluation', 'harness_liveness_escalation', 'task_watchdog', 'stranded_issue_recovery']);

/** A chat conversation or a routine/watch/system task: not management work. */
export function isExcluded(i: IssueLite): boolean {
  if (i.isChat || i.id.startsWith('chat:') || (i.identifier ?? '').startsWith('chat:')) return true;
  if (CHAT_TITLE.test(i.title) || WATCH_TITLE.test(i.title)) return true;
  const k = i.originKind;
  if (!k || k === 'manual') return false;
  // Every other origin (routine, chat channel, onboarding chat, dashboards, plugin approval tasks, watchdogs) is system generated.
  return ROUTINE_KINDS.has(k) || k.includes('chat') || k.includes('conversation') || k.startsWith('responsibility') || k.startsWith('plugin:') || k.startsWith('onboarding') || k.includes('watchdog') || k.includes('review') || k.includes('recovery') || k.includes('evaluation') || k.includes('escalation');
}

export interface Names { agents: Map<string, string> }

function ownerOf(i: IssueLite, names: Names): OwnerView | null {
  if (i.assigneeAgentId) return { kind: 'agent', name: redact(names.agents.get(i.assigneeAgentId) ?? 'Unknown agent', 80) };
  if (i.assigneeUserId) return { kind: 'user', name: 'A person' };
  return null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export function priorityRank(p: string): number { return PRIORITY_RANK[p] ?? 4; }
const ago = (ms: number, now: number) => Math.max(0, now - ms);
const hoursText = (ms: number) => ms >= 2 * DAY ? `${Math.floor(ms / DAY)} days` : `${Math.max(1, Math.floor(ms / HOUR))} hours`;

/** Builds everything the project view and the portfolio need from one project's issues. */
export function buildOverview(project: ProjectLite, all: IssueLite[], names: Names, now: number): OverviewModel {
  const byId = new Map(all.map((i) => [i.id, i]));
  const childrenOf = new Map<string, IssueLite[]>();
  for (const i of all) if (i.parentId && byId.has(i.parentId)) (childrenOf.get(i.parentId) ?? childrenOf.set(i.parentId, []).get(i.parentId)!).push(i);

  // Excluded roots hide their whole subtree.
  const excluded = new Set<string>();
  const markExcluded = (id: string, seen: Set<string>) => {
    if (seen.has(id)) return; seen.add(id); excluded.add(id);
    for (const c of childrenOf.get(id) ?? []) markExcluded(c.id, seen);
  };
  for (const i of all) if (isExcluded(i)) markExcluded(i.id, new Set());
  const scope = all.filter((i) => !excluded.has(i.id));

  // Features: top-level work. A task whose parent we cannot see (other project, private) still counts as top-level.
  const roots = scope.filter((i) => !i.parentId || !byId.has(i.parentId));
  const goalTitle = new Map(project.goals.map((g) => [g.id, redact(g.title, 120)]));

  const descendants = (id: string): IssueLite[] => {
    const out: IssueLite[] = []; const seen = new Set<string>([id]); const stack = [...(childrenOf.get(id) ?? [])];
    while (stack.length) { const c = stack.pop()!; if (seen.has(c.id)) continue; seen.add(c.id); out.push(c); stack.push(...(childrenOf.get(c.id) ?? [])); }
    return out;
  };

  const features: FeatureView[] = roots.map((f) => {
    const desc = descendants(f.id);
    const counted = desc.filter((d) => d.status !== 'cancelled');
    const done = counted.filter((d) => d.status === 'done').length;
    const progress: Progress = counted.length
      ? { done, total: counted.length, pct: Math.round((done / counted.length) * 100) }
      : { done: 0, total: 0, pct: f.status === 'done' ? 100 : null };
    const activity = Math.max(f.lastActivityAt ?? f.updatedAt ?? f.createdAt ?? 0, ...desc.map((d) => d.lastActivityAt ?? d.updatedAt ?? 0));
    const bucket = bucketOf(f.status);
    const open = (f.blockedBy ?? []).find((b) => b.status !== 'done' && b.status !== 'cancelled') ?? (bucket === 'blocked' ? (f.blockedBy ?? [])[0] : undefined);
    const kids = [...(childrenOf.get(f.id) ?? [])].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    return {
      id: f.id, identifier: f.identifier, title: redact(f.title), status: f.status, bucket, priority: f.priority,
      owner: ownerOf(f, names), progress, createdAt: f.createdAt, lastActivityAt: activity || null, completedAt: f.completedAt, cancelledAt: f.cancelledAt,
      blocker: open ? { identifier: open.identifier, title: redact(open.title, 120) } : null,
      goal: f.goalId ? goalTitle.get(f.goalId) ?? null : null,
      children: kids.slice(0, CHILD_CAP).map((c) => ({ id: c.id, identifier: c.identifier, title: redact(c.title), status: c.status, bucket: bucketOf(c.status), owner: ownerOf(c, names), completedAt: c.completedAt })),
      childCount: kids.length,
    };
  });

  const count = (b: Bucket) => features.filter((f) => f.bucket === b).length;
  const done = count('delivered'); const cancelled = count('cancelled');
  const denom = features.length - cancelled;

  // Delivery numbers use every in-scope task (features and sub-tasks), by completion date.
  const finished = scope.filter((i) => i.status === 'done' && i.completedAt != null);
  const inLast = (days: number) => finished.filter((i) => now - i.completedAt! <= days * DAY && i.completedAt! <= now);
  const cycle = inLast(30).filter((i) => i.createdAt != null).map((i) => Math.max(0, i.completedAt! - i.createdAt!));
  const medianMs = median(cycle);
  const activeTasks = scope.filter((i) => bucketOf(i.status) === 'active');
  let oldest: Kpis['oldestActive'] = null;
  for (const i of activeTasks) {
    const since = i.startedAt ?? i.createdAt; if (since == null) continue;
    const age = ago(since, now);
    if (!oldest || age > oldest.ageDays * DAY) oldest = { identifier: i.identifier, title: redact(i.title, 120), ageDays: age / DAY };
  }
  if (oldest) oldest.ageDays = Math.round(oldest.ageDays * 10) / 10;

  const kpis: Kpis = {
    featuresTotal: features.length, planned: count('planned'), active: count('active'), blocked: count('blocked'), done, cancelled,
    percentComplete: denom > 0 ? Math.round((done / denom) * 100) : null,
    doneLast7: inLast(7).length, doneLast30: inLast(30).length,
    medianCycleDays: medianMs == null ? null : Math.round((medianMs / DAY) * 10) / 10,
    oldestActive: oldest,
  };

  // Risks.
  const risk = (kind: RiskKind, i: IssueLite, detail: string): RiskItem => ({ kind, id: i.id, identifier: i.identifier, title: redact(i.title, 120), detail });
  const groups: Record<RiskKind, RiskItem[]> = { blocked_long: [], stale_active: [], high_priority_open: [], no_owner: [] };
  for (const i of scope) {
    const b = bucketOf(i.status);
    if (b === 'blocked') {
      const since = i.blockedSince ?? i.updatedAt;
      if (since != null && now - since > DAY) groups.blocked_long.push(risk('blocked_long', i, `Blocked for ${hoursText(now - since)}`));
    } else if (b === 'active') {
      const last = i.lastActivityAt ?? i.updatedAt;
      if (last != null && now - last > 2 * DAY) groups.stale_active.push(risk('stale_active', i, `No activity for ${hoursText(now - last)}`));
    }
  }
  const rootIds = new Set(roots.map((r) => r.id));
  for (const i of roots) {
    const b = bucketOf(i.status);
    if (b === 'delivered' || b === 'cancelled') continue;
    if (i.priority === 'critical' || i.priority === 'high') groups.high_priority_open.push(risk('high_priority_open', i, `${i.priority === 'critical' ? 'Critical' : 'High'} priority, ${b === 'planned' ? 'not started' : b}`));
    if (!i.assigneeAgentId && !i.assigneeUserId && rootIds.has(i.id)) groups.no_owner.push(risk('no_owner', i, 'Nobody is responsible for it yet'));
  }
  const order: RiskKind[] = ['blocked_long', 'stale_active', 'high_priority_open', 'no_owner'];
  const risks: RiskGroup[] = order.map((kind) => ({ kind, label: RISK_LABELS[kind], count: groups[kind].length, items: groups[kind].slice(0, RISK_ITEM_CAP) }));

  // Trend: eight rolling 7-day windows, oldest first, the last one ending now.
  const trend: TrendWeek[] = [];
  for (let w = 7; w >= 0; w--) {
    const end = now - w * 7 * DAY; const start = end - 7 * DAY;
    const inWin = (t: number | null) => t != null && t > start && t <= end;
    trend.push({ start, completed: finished.filter((i) => inWin(i.completedAt)).length, created: scope.filter((i) => inWin(i.createdAt)).length });
  }

  const rootSet = rootIds;
  const recent: DeliveredRow[] = [...finished].sort((a, b) => b.completedAt! - a.completedAt!).slice(0, 10)
    .map((i) => ({ id: i.id, identifier: i.identifier, title: redact(i.title), completedAt: i.completedAt!, isFeature: rootSet.has(i.id) }));

  return { kpis, features, risks, trend, recent };
}

/** Header numbers plus the count of risks, for the portfolio list. */
export interface PortfolioRow {
  projectId: string; urlKey: string; name: string; status: string; targetDate: string | null; lead: string | null;
  kpis: Kpis; riskCount: number; lastActivityAt: number | null;
}
export function portfolioRow(project: ProjectLite, model: OverviewModel, leadName: string | null): PortfolioRow {
  return {
    projectId: project.id, urlKey: project.urlKey, name: redact(project.name, 120), status: project.status, targetDate: project.targetDate,
    lead: leadName ? redact(leadName, 80) : null,
    kpis: model.kpis, riskCount: model.risks.reduce((n, g) => n + g.count, 0),
    lastActivityAt: model.features.reduce<number | null>((m, f) => (f.lastActivityAt != null && (m == null || f.lastActivityAt > m) ? f.lastActivityAt : m), null),
  };
}
