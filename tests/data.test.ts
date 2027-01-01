import test from 'node:test';
import assert from 'node:assert/strict';
import { OverviewService, MAX_ISSUES, type Ports } from '../src/data.ts';

let clock = Date.parse('2026-12-29T12:00:00Z');
function ports(over: Partial<Ports> & { issues?: any[] } = {}): Ports & { calls: Record<string, number> } {
  const calls: Record<string, number> = { issues: 0, projects: 0, blockers: 0 };
  const all = over.issues ?? [];
  return {
    calls,
    listProjects: async () => { calls.projects++; return [{ id: 'p1', name: 'One', urlKey: 'one', status: 'planned' }, { id: 'p2', name: 'Mine', personalOwnerUserId: 'u', status: 'planned' }, { id: 'p3', name: 'Gone', archivedAt: '2026-01-01', status: 'planned' }]; },
    getProject: async (_c, id) => (id === 'p1' ? { id: 'p1', name: 'One', urlKey: 'one', status: 'planned', leadAgentId: 'a1', goals: [] } : null),
    listIssues: async (_c, _p, offset, limit) => { calls.issues++; return all.slice(offset, offset + limit); },
    blockers: async () => { calls.blockers++; return [{ id: 'b1', identifier: 'X-1', title: 'Blocker', status: 'todo' }]; },
    agentNames: async () => new Map([['a1', 'Lead Agent']]),
    now: () => clock,
    ...over,
  };
}
const iss = (n: number, o: any = {}) => ({ id: `i${n}`, identifier: `X-${n}`, title: `T${n}`, status: 'todo', priority: 'medium', parentId: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-28T00:00:00Z', ...o });

test('project overview reads issues, names the lead and caches for a short time', async () => {
  const p = ports({ issues: [iss(1), iss(2, { status: 'done', completedAt: '2026-12-28T00:00:00Z' })] });
  const svc = new OverviewService(p);
  const a = await svc.projectOverview('c', 'p1');
  assert.equal(a?.project.lead, 'Lead Agent'); assert.equal(a?.model.kpis.featuresTotal, 2); assert.equal(a?.truncated, false);
  await svc.projectOverview('c', 'p1');
  assert.equal(p.calls.issues, 1, 'second call served from the cache');
  clock += 61_000;
  await svc.projectOverview('c', 'p1');
  assert.equal(p.calls.issues, 2, 'cache expired');
});

test('unknown project gives null', async () => { assert.equal(await new OverviewService(ports()).projectOverview('c', 'nope'), null); });

test('pagination stops at the cap and says so; duplicates and hidden issues are dropped', async () => {
  const many = Array.from({ length: MAX_ISSUES + 300 }, (_, i) => iss(i));
  const a = await new OverviewService(ports({ issues: many })).projectOverview('c', 'p1');
  assert.equal(a?.truncated, true); assert.equal(a?.issuesRead, MAX_ISSUES);
  const b = await new OverviewService(ports({ issues: [iss(1), iss(1), iss(2, { hiddenAt: '2026-12-01' })] })).projectOverview('c', 'p1');
  assert.equal(b?.model.kpis.featuresTotal, 1);
});

test('blocked issues without blocker data are looked up through the relation read', async () => {
  const p = ports({ issues: [iss(1, { status: 'blocked' }), iss(2, { status: 'blocked', blockedBy: [{ id: 'z', identifier: 'X-5', title: 'Known', status: 'todo' }] })] });
  const a = await new OverviewService(p).projectOverview('c', 'p1');
  assert.equal(p.calls.blockers, 1);
  assert.equal(a?.model.features.find((f) => f.identifier === 'X-1')?.blocker?.identifier, 'X-1');
  assert.equal(a?.model.features.find((f) => f.identifier === 'X-2')?.blocker?.identifier, 'X-5');
});

test('a failing relation read does not fail the overview', async () => {
  const p = ports({ issues: [iss(1, { status: 'blocked' })], blockers: async () => { throw new Error('no'); } });
  assert.equal((await new OverviewService(p).projectOverview('c', 'p1'))?.model.kpis.blocked, 1);
});

test('portfolio skips personal and archived projects', async () => {
  const p = ports({ issues: [iss(1)] });
  const pf = await new OverviewService(p).portfolio('c');
  assert.deepEqual(pf.projects.map((r) => r.name), ['One']);
  assert.equal(pf.projects[0].lead, 'Lead Agent'); assert.equal(pf.projects[0].kpis.planned, 1);
});

test('a failed read is not cached', async () => {
  let fail = true;
  const p = ports({ getProject: async () => { if (fail) throw new Error('down'); return { id: 'p1', name: 'One', urlKey: 'one', status: 'planned' }; } });
  const svc = new OverviewService(p);
  await assert.rejects(svc.projectOverview('c', 'p1'));
  fail = false;
  assert.ok(await svc.projectOverview('c', 'p1'));
});

test('a manual Refresh token skips the cache once; the same token then reads from the cache', async () => {
  const p = ports({ issues: [iss(1)] });
  const svc = new OverviewService(p);
  await svc.projectOverview('c', 'p1');
  await svc.projectOverview('c', 'p1', 't1');
  assert.equal(p.calls.issues, 2, 'new token reloads at once');
  await svc.projectOverview('c', 'p1', 't1');
  assert.equal(p.calls.issues, 2, 'same token within the cache time is cached');
  await svc.portfolio('c'); await svc.portfolio('c', 't2');
  assert.equal(p.calls.projects, 2, 'portfolio honours the token too');
});
