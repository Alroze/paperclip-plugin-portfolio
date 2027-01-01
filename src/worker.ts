import { definePlugin, runWorker, type PluginContext } from '@paperclipai/plugin-sdk';
import { OverviewService, type Ports } from './data.ts';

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
  async setup(ctx) { register(ctx, new OverviewService(portsFor(ctx))); },
  async onHealth() { return { status: 'ok' }; },
});

export default plugin;
runWorker(plugin, import.meta.url);
