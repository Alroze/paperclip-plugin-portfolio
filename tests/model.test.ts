import test from 'node:test';
import assert from 'node:assert/strict';
import { bucketOf, buildOverview, isExcluded, redact, DAY, HOUR, type IssueLite, type ProjectLite } from '../src/model.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const project: ProjectLite = { id: 'p1', urlKey: 'p1', name: 'P', description: null, status: 'in_progress', targetDate: null, leadAgentId: null, goals: [{ id: 'g1', title: 'Ship it' }] };
const names = { agents: new Map([['a1', 'Dev One']]) };
let n = 0;
function issue(o: Partial<IssueLite> = {}): IssueLite {
  n++;
  return { id: `i${n}`, identifier: `X-${n}`, title: `Task ${n}`, status: 'todo', priority: 'medium', parentId: null, assigneeAgentId: 'a1', assigneeUserId: null, originKind: 'manual', isChat: false, goalId: null,
    createdAt: NOW - 10 * DAY, startedAt: null, completedAt: null, cancelledAt: null, updatedAt: NOW - HOUR, lastActivityAt: NOW - HOUR, blockedSince: null, blockedBy: null, ...o };
}
const build = (xs: IssueLite[]) => buildOverview(project, xs, names, NOW);

test('every status maps to a bucket', () => {
  const m: Record<string, string> = { backlog: 'planned', todo: 'planned', in_progress: 'active', in_review: 'active', blocked: 'blocked', done: 'delivered', cancelled: 'cancelled', weird: 'planned' };
  for (const [s, b] of Object.entries(m)) assert.equal(bucketOf(s), b, s);
});

test('empty project', () => {
  const o = build([]);
  assert.equal(o.kpis.featuresTotal, 0);
  assert.equal(o.kpis.percentComplete, null);
  assert.equal(o.kpis.medianCycleDays, null);
  assert.equal(o.kpis.oldestActive, null);
  assert.equal(o.features.length, 0);
  assert.equal(o.trend.length, 8);
  assert.ok(o.trend.every((w) => w.completed === 0 && w.created === 0));
  assert.deepEqual(o.risks.map((r) => r.count), [0, 0, 0, 0]);
  assert.equal(o.recent.length, 0);
});

test('feature counts per bucket and percent complete excludes cancelled', () => {
  const o = build([
    issue({ status: 'backlog' }), issue({ status: 'todo' }), issue({ status: 'in_progress', startedAt: NOW - DAY }), issue({ status: 'in_review' }),
    issue({ status: 'blocked' }), issue({ status: 'done', completedAt: NOW - DAY }), issue({ status: 'done', completedAt: NOW - 2 * DAY }), issue({ status: 'cancelled', cancelledAt: NOW }),
  ]);
  const k = o.kpis;
  assert.deepEqual([k.featuresTotal, k.planned, k.active, k.blocked, k.done, k.cancelled], [8, 2, 2, 1, 2, 1]);
  assert.equal(k.percentComplete, Math.round((2 / 7) * 100));
});

test('percent complete is null when everything is cancelled', () => {
  assert.equal(build([issue({ status: 'cancelled' })]).kpis.percentComplete, null);
});

test('feature progress counts nested descendants and skips cancelled ones', () => {
  const f = issue({ status: 'in_progress' });
  const c1 = issue({ parentId: f.id, status: 'done', completedAt: NOW - DAY });
  const c2 = issue({ parentId: f.id, status: 'in_progress' });
  const g1 = issue({ parentId: c2.id, status: 'done', completedAt: NOW - DAY });
  const g2 = issue({ parentId: c2.id, status: 'todo' });
  const x = issue({ parentId: c2.id, status: 'cancelled' });
  const o = build([f, c1, c2, g1, g2, x]);
  assert.equal(o.features.length, 1, 'only the top-level issue is a feature');
  assert.deepEqual(o.features[0].progress, { done: 2, total: 4, pct: 50 });
  assert.equal(o.features[0].childCount, 2, 'direct children listed');
  assert.equal(o.features[0].owner?.name, 'Dev One');
});

test('feature without children: done is 100 percent, open has no progress', () => {
  const o = build([issue({ status: 'done', completedAt: NOW }), issue()]);
  const by = Object.fromEntries(o.features.map((f) => [f.status, f.progress]));
  assert.equal(by.done.pct, 100); assert.equal(by.todo.pct, null);
});

test('chats and routine tasks are excluded, with their sub-tasks', () => {
  const chat = issue({ title: 'Chat with Tech Lead' });
  const chatKid = issue({ parentId: chat.id, status: 'done', completedAt: NOW - HOUR });
  const flagged = issue({ isChat: true });
  const routine = issue({ originKind: 'routine_execution', title: 'Daily thing' });
  const watch = issue({ title: 'Keep work moving: 60-minute company watch' });
  const approval = issue({ originKind: 'plugin:mzaferyahsi.azure-devops:approval' });
  const chatId = issue({ id: 'chat:123' });
  const real = issue();
  const o = build([chat, chatKid, flagged, routine, watch, approval, chatId, real]);
  assert.deepEqual(o.features.map((f) => f.id), [real.id]);
  assert.equal(o.kpis.doneLast7, 0, 'the chat sub-task is not delivery');
  assert.ok(isExcluded(chat) && !isExcluded(real));
});

test('a task whose parent is not visible still counts as a feature', () => {
  const o = build([issue({ parentId: 'private-parent' })]);
  assert.equal(o.features.length, 1);
});

test('throughput and median cycle time use done tasks in the window', () => {
  const o = build([
    issue({ status: 'done', createdAt: NOW - 4 * DAY, completedAt: NOW - 2 * DAY }),   // 2 d, in 7
    issue({ status: 'done', createdAt: NOW - 9 * DAY, completedAt: NOW - 6 * DAY }),   // 3 d, in 7
    issue({ status: 'done', createdAt: NOW - 30 * DAY, completedAt: NOW - 20 * DAY }), // 10 d, in 30 only
    issue({ status: 'done', createdAt: NOW - 90 * DAY, completedAt: NOW - 60 * DAY }), // outside
  ]);
  assert.equal(o.kpis.doneLast7, 2); assert.equal(o.kpis.doneLast30, 3);
  assert.equal(o.kpis.medianCycleDays, 3);
  assert.equal(o.recent.length, 4);
  assert.ok(o.recent[0].completedAt >= o.recent[1].completedAt, 'newest first');
  assert.ok(o.recent[0].isFeature);
});

test('trend buckets completions and creations into 8 weekly windows', () => {
  const o = build([
    issue({ status: 'done', createdAt: NOW - 2 * DAY, completedAt: NOW - DAY }),
    issue({ status: 'done', createdAt: NOW - 20 * DAY, completedAt: NOW - 10 * DAY }),
    issue({ createdAt: NOW - 55 * DAY }),
  ]);
  assert.equal(o.trend.length, 8);
  assert.equal(o.trend[7].completed, 1); assert.equal(o.trend[6].completed, 1);
  assert.equal(o.trend[7].created, 1); // the first done task
  assert.equal(o.trend[0].created, 1); // 55 days ago is in the oldest window
  assert.ok(o.trend[0].start < o.trend[7].start);
});

test('aging work in progress finds the oldest active item', () => {
  const o = build([issue({ status: 'in_progress', startedAt: NOW - 5 * DAY }), issue({ status: 'in_review', startedAt: NOW - 12 * DAY, title: 'Old one' }), issue({ status: 'todo', createdAt: NOW - 100 * DAY })]);
  assert.equal(o.kpis.oldestActive?.ageDays, 12); assert.equal(o.kpis.oldestActive?.title, 'Old one');
});

test('risk rules', () => {
  const blockedLong = issue({ status: 'blocked', blockedSince: NOW - 30 * HOUR, blockedBy: [{ id: 'b', identifier: 'X-1', title: 'Other', status: 'todo' }] });
  const blockedShort = issue({ status: 'blocked', blockedSince: NOW - 3 * HOUR });
  const stale = issue({ status: 'in_progress', lastActivityAt: NOW - 3 * DAY, updatedAt: NOW - 3 * DAY, startedAt: NOW - 4 * DAY });
  const fresh = issue({ status: 'in_progress', lastActivityAt: NOW - HOUR });
  const staleTodo = issue({ status: 'todo', lastActivityAt: NOW - 9 * DAY, updatedAt: NOW - 9 * DAY });
  const crit = issue({ priority: 'critical' });
  const highDone = issue({ priority: 'high', status: 'done', completedAt: NOW });
  const high = issue({ priority: 'high', status: 'in_progress' });
  const orphan = issue({ assigneeAgentId: null });
  const orphanDone = issue({ assigneeAgentId: null, status: 'done', completedAt: NOW });
  const o = build([blockedLong, blockedShort, stale, fresh, staleTodo, crit, highDone, high, orphan, orphanDone]);
  const g = Object.fromEntries(o.risks.map((r) => [r.kind, r.items.map((x) => x.id)]));
  assert.deepEqual(g.blocked_long, [blockedLong.id]);
  assert.deepEqual(g.stale_active, [stale.id]);
  assert.deepEqual(g.high_priority_open.sort(), [crit.id, high.id].sort());
  assert.deepEqual(g.no_owner, [orphan.id]);
  assert.equal(o.features.find((f) => f.id === blockedLong.id)?.blocker?.identifier, 'X-1');
});

test('a feature blocked by a finished issue shows no blocker unless it is blocked, then the first', () => {
  const f = issue({ status: 'blocked', blockedBy: [{ id: 'z', identifier: 'X-9', title: 'Done thing', status: 'done' }] });
  assert.equal(build([f]).features[0].blocker?.identifier, 'X-9');
  const g = issue({ status: 'todo', blockedBy: [{ id: 'z', identifier: 'X-9', title: 'Done thing', status: 'done' }] });
  assert.equal(build([g]).features[0].blocker, null);
});

test('feature goal comes from the project goals; last activity includes descendants', () => {
  const f = issue({ goalId: 'g1', lastActivityAt: NOW - 5 * DAY, updatedAt: NOW - 5 * DAY });
  const c = issue({ parentId: f.id, lastActivityAt: NOW - HOUR });
  const o = build([f, c]);
  assert.equal(o.features[0].goal, 'Ship it'); assert.equal(o.features[0].lastActivityAt, NOW - HOUR);
});

test('redaction hides token-like strings and long text', () => {
  assert.equal(redact('Rotate ghp_abcdefghijklmnopqrstuvwxyz0123 now'), 'Rotate [hidden] now');
  assert.equal(redact('use Bearer abcdefghijklmnopqrstuvwxyz123456'), 'use [hidden]');
  assert.equal(redact('token: hunter22secret ok'), '[hidden] ok');
  assert.equal(redact('a'.repeat(300)).length <= 200, true);
  const o = build([issue({ title: 'Leaked sk-abcdefghijklmnopqrstuv in logs' })]);
  assert.equal(o.features[0].title, 'Leaked [hidden] in logs');
});
