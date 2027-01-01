// Reads from the host through small ports (so tests can fake them), bounded and cached for a short time.
import { buildOverview, portfolioRow, type BlockerLite, type IssueLite, type OverviewModel, type PortfolioRow, type ProjectLite } from './model.ts';

export const MAX_ISSUES = 2000;
const PAGE = 500;
const MAX_PROJECTS = 100;
const RELATION_LOOKUPS = 40;
export const CACHE_MS = 10_000;

type Raw = Record<string, any>;
export interface Ports {
  listProjects(companyId: string, offset: number, limit: number): Promise<Raw[]>;
  getProject(companyId: string, projectId: string): Promise<Raw | null>;
  listIssues(companyId: string, projectId: string, offset: number, limit: number): Promise<Raw[]>;
  blockers(companyId: string, issueId: string): Promise<Raw[]>;
  agentNames(companyId: string): Promise<Map<string, string>>;
  now(): number;
}

const ms = (v: unknown): number | null => {
  if (v == null) return null;
  const t = typeof v === 'number' ? v : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
};
const blockerOf = (b: Raw): BlockerLite => ({ id: String(b.id), identifier: b.identifier ?? null, title: String(b.title ?? ''), status: String(b.status ?? '') });

export function toIssue(r: Raw): IssueLite {
  return {
    id: String(r.id), identifier: r.identifier ?? null, title: String(r.title ?? ''), status: String(r.status ?? 'backlog'), priority: String(r.priority ?? 'medium'),
    parentId: r.parentId ?? null, assigneeAgentId: r.assigneeAgentId ?? null, assigneeUserId: r.assigneeUserId ?? null,
    originKind: r.originKind ?? null,
    isChat: !!(r.conversationAgentId || r.conversationUserId || r.externalChannelProvider || r.externalChannelBinding),
    goalId: r.goalId ?? null, createdAt: ms(r.createdAt), startedAt: ms(r.startedAt), completedAt: ms(r.completedAt), cancelledAt: ms(r.cancelledAt),
    updatedAt: ms(r.updatedAt), lastActivityAt: ms(r.lastActivityAt), blockedSince: ms(r.blockedTransitionAt),
    blockedBy: Array.isArray(r.blockedBy) ? r.blockedBy.map(blockerOf) : null,
  };
}

export function toProject(r: Raw): ProjectLite {
  const goals = Array.isArray(r.goals) ? r.goals : [];
  return {
    id: String(r.id), urlKey: String(r.urlKey ?? r.id), name: String(r.name ?? 'Project'), description: r.description ?? null, status: String(r.status ?? 'planned'),
    targetDate: r.targetDate ? String(r.targetDate).slice(0, 10) : null, leadAgentId: r.leadAgentId ?? null,
    goals: goals.map((g: Raw) => ({ id: String(g.id), title: String(g.title ?? g.name ?? '') })),
  };
}

export interface ProjectOverview {
  generatedAt: number;
  project: { id: string; urlKey: string; name: string; description: string | null; status: string; targetDate: string | null; lead: string | null; goals: string[] };
  model: OverviewModel;
  truncated: boolean;
  issuesRead: number;
}
export interface Portfolio { generatedAt: number; projects: PortfolioRow[]; truncatedProjects: boolean }

type Entry<T> = { at: number; value?: T; pending?: Promise<T>; fresh?: string };

export class OverviewService {
  private cache = new Map<string, Entry<unknown>>();
  private p: Ports;
  constructor(p: Ports) { this.p = p; }

  /** `fresh` is a token from a manual Refresh: a token not seen before skips the cache once. */
  private cached<T>(key: string, load: () => Promise<T>, fresh?: string): Promise<T> {
    const now = this.p.now(); const e = this.cache.get(key) as Entry<T> | undefined;
    if (e?.pending) return e.pending;
    const forced = !!fresh && fresh !== e?.fresh;
    if (!forced && e && e.value !== undefined && now - e.at < CACHE_MS) return Promise.resolve(e.value);
    const token = fresh ?? e?.fresh;
    const pending = load().then((value) => { this.cache.set(key, { at: this.p.now(), value, fresh: token }); return value; }, (err) => { this.cache.delete(key); throw err; });
    this.cache.set(key, { at: now, pending, fresh: token });
    if (this.cache.size > 200) for (const k of this.cache.keys()) { if (this.cache.size <= 100) break; this.cache.delete(k); }
    return pending;
  }

  private async loadIssues(companyId: string, projectId: string): Promise<{ issues: IssueLite[]; truncated: boolean }> {
    const seen = new Map<string, IssueLite>(); let truncated = false;
    for (let offset = 0; ; offset += PAGE) {
      const page = await this.p.listIssues(companyId, projectId, offset, PAGE);
      for (const r of page) if (!seen.has(String(r.id)) && !r.hiddenAt) seen.set(String(r.id), toIssue(r));
      if (page.length < PAGE) break;
      if (offset + PAGE >= MAX_ISSUES) { truncated = true; break; }
    }
    const issues = [...seen.values()];
    // Blocked tasks the list did not describe: ask the relation read, a few only.
    let lookups = 0;
    for (const i of issues) {
      if (i.status !== 'blocked' || i.blockedBy !== null || lookups >= RELATION_LOOKUPS) continue;
      lookups++;
      try { i.blockedBy = (await this.p.blockers(companyId, i.id)).map(blockerOf); } catch { i.blockedBy = []; }
    }
    return { issues, truncated };
  }

  private async build(companyId: string, project: ProjectLite): Promise<{ model: OverviewModel; truncated: boolean; count: number; names: Map<string, string> }> {
    const [{ issues, truncated }, agents] = await Promise.all([this.loadIssues(companyId, project.id), this.p.agentNames(companyId).catch(() => new Map<string, string>())]);
    return { model: buildOverview(project, issues, { agents }, this.p.now()), truncated, count: issues.length, names: agents };
  }

  projectOverview(companyId: string, projectId: string, fresh?: string): Promise<ProjectOverview | null> {
    return this.cached(`p:${companyId}:${projectId}`, async () => {
      const raw = await this.p.getProject(companyId, projectId);
      if (!raw) return null;
      const project = toProject(raw);
      const { model, truncated, count, names } = await this.build(companyId, project);
      return {
        generatedAt: this.p.now(),
        project: { id: project.id, urlKey: project.urlKey, name: project.name, description: project.description, status: project.status, targetDate: project.targetDate,
          lead: project.leadAgentId ? names.get(project.leadAgentId) ?? null : null, goals: project.goals.map((g) => g.title).filter(Boolean) },
        model, truncated, issuesRead: count,
      };
    }, fresh);
  }

  portfolio(companyId: string, fresh?: string): Promise<Portfolio> {
    return this.cached(`c:${companyId}`, async () => {
      const raws: Raw[] = [];
      for (let o = 0; o < MAX_PROJECTS; o += 100) { const page = await this.p.listProjects(companyId, o, 100); raws.push(...page); if (page.length < 100) break; }
      const projects = raws.filter((r) => !r.archivedAt && !r.personalOwnerUserId).map(toProject);
      const rows: PortfolioRow[] = [];
      // One project at a time keeps the host load flat.
      for (const project of projects) {
        const ov = await this.projectOverview(companyId, project.id);
        if (!ov) continue;
        rows.push(portfolioRow(project, ov.model, ov.project.lead));
      }
      return { generatedAt: this.p.now(), projects: rows, truncatedProjects: raws.length >= MAX_PROJECTS };
    }, fresh);
  }
}
