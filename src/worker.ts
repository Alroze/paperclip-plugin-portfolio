import { definePlugin, runWorker, type PluginContext } from '@paperclipai/plugin-sdk';
import { OverviewService, type Ports } from './data.ts';
import { parseConfig, type WatchConfig } from './stall.ts';
import { runStallCheck, type WatchPorts, type WatchState } from './watch.ts';

export function portsFor(ctx: PluginContext): Ports {
  return {
    listProjects: (companyId, offset, limit) => ctx.projects.list({ companyId, offset, limit }) as Promise<any[]>,
    getProject: (companyId, projectId) => ctx.projects.get(projectId, companyId) as Promise<any>,
    listIssues: (companyId, projectId, offset, limit) => ctx.issues.list({ companyId, projectId, offset, limit }) as Promise<any[]>,
    blockers: async (companyId, issueId) => (await ctx.issues.relations.get(issueId, companyId)).blockedBy as any[],
    agentNames: async (companyId) => new Map((await ctx.agents.list({ companyId, limit: 200 })).map((a) => [a.id, a.name])),
    now: () => Date.now(),
  };
}

const STATE_KEY = 'stall-watch';
const stateScope = (companyId: string) => ({ scopeKind: 'company' as const, scopeId: companyId, stateKey: STATE_KEY });

export function watchPortsFor(ctx: PluginContext): WatchPorts {
  return {
    getIssue: (companyId, ref) => ctx.issues.get(ref, companyId) as Promise<any>,
    subtree: (companyId, rootId) => ctx.issues.getSubtree(rootId, companyId, { includeRoot: false, includeRelations: true }) as Promise<any>,
    comments: (companyId, issueId) => ctx.issues.listComments(issueId, companyId) as Promise<any[]>,
    runs: async (companyId, issueId) => (await ctx.issues.summaries.getOrchestration({ issueId, companyId })).runs,
    agents: (companyId) => ctx.agents.list({ companyId, limit: 200 }) as Promise<any[]>,
    comment: async (companyId, issueId, body) => { await ctx.issues.createComment(issueId, body, companyId); },
    wake: async (companyId, agentId, prompt, reason) => { await ctx.agents.invoke(agentId, companyId, { prompt, reason }); },
    card: async (companyId, issueId, c) => {
      await ctx.issues.requestConfirmation(issueId, {
        idempotencyKey: c.idempotencyKey, title: c.title, continuationPolicy: 'none',
        payload: { version: 1, prompt: c.prompt, detailsMarkdown: c.details, acceptLabel: 'I will handle it', rejectLabel: 'Leave it with the CEO' },
      }, companyId);
    },
    load: async (companyId) => (await ctx.state.get(stateScope(companyId))) as WatchState | null,
    save: (companyId, state) => ctx.state.set(stateScope(companyId), state),
    warn: (message, meta) => ctx.logger.warn(message, meta),
    now: () => Date.now(),
  };
}

/** Companies with watched features, as the host delivers their saved settings (at startup and on every save). */
const watched = new Map<string, WatchConfig>();

export function noteConfig(raw: unknown, companyId: string | null | undefined): void {
  if (!companyId) return;
  const cfg = parseConfig(raw);
  if (cfg.watchedFeatures.length) watched.set(companyId, cfg);
  else watched.delete(companyId);
}

export function registerWatch(ctx: PluginContext, ports: WatchPorts): void {
  ctx.jobs.register('stall-watch', async () => {
    for (const [companyId, cfg] of watched) {
      try { await runStallCheck(ports, companyId, cfg); } catch (e) { ctx.logger.warn('stall watch failed', { companyId, error: String(e instanceof Error ? e.message : e).slice(0, 200) }); }
    }
  });
  ctx.data.register('stall-watch', async (p) => {
    const companyId = need(p, 'companyId'); const projectId = need(p, 'projectId');
    const cfg = watched.get(companyId);
    if (!cfg) return { configured: false, checkedAt: null, features: [] };
    const state = await ports.load(companyId);
    return {
      configured: true, checkedAt: state?.checkedAt ?? null, checkMinutes: cfg.checkMinutes,
      features: (state?.features ?? []).filter((f) => cfg.watchedFeatures.includes(f.ref) && (f.projectId === null || f.projectId === projectId)),
    };
  });
}

const need = (p: Record<string, unknown>, k: string): string => {
  if (typeof p[k] !== 'string' || !p[k]) throw new Error(`${k} is required`);
  return p[k] as string;
};
const freshOf = (p: Record<string, unknown>): string | undefined => (typeof p.fresh === 'string' && p.fresh ? p.fresh.slice(0, 40) : undefined);

export function register(ctx: PluginContext, svc: OverviewService): void {
  // The project page's Overview tab. Reads only; private tasks the host will not show the plugin never appear.
  ctx.data.register('project-overview', async (p) => svc.projectOverview(need(p, 'companyId'), need(p, 'projectId'), freshOf(p)));
  // The projects overview page: top-line numbers for every project.
  ctx.data.register('portfolio', async (p) => svc.portfolio(need(p, 'companyId'), freshOf(p)));
}

const plugin = definePlugin({
  multiCompanyConfig: true,
  async setup(ctx) {
    register(ctx, new OverviewService(portsFor(ctx)));
    registerWatch(ctx, watchPortsFor(ctx));
  },
  async onConfigChanged(config, context) { noteConfig(config, context?.companyId); },
  async onHealth() { return { status: 'ok' }; },
});

export default plugin;
runWorker(plugin, import.meta.url);
