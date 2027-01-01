import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSignals, MIN, needsEscalation, nextMarks, orcaWorkerActive, parseConfig, type TaskFacts } from '../src/stall.ts';
import { runStallCheck, type WatchPorts, type WatchState } from '../src/watch.ts';

const T0 = Date.parse('2027-01-01T12:00:00Z');
const ago = (min: number) => T0 - min * MIN;
const facts = (o: Partial<TaskFacts> = {}): TaskFacts => ({ status: 'in_progress', updatedAt: ago(47), createdAt: ago(500), blockers: [], hasOpenChildren: false, comments: [], runs: [], ...o });
const kinds = (o: Partial<TaskFacts>) => computeSignals(facts(o), 30 * MIN, T0).map((s) => s.kind);
const run = (status: string, min: number) => ({ status, createdAt: ago(min), startedAt: ago(min), finishedAt: status === 'running' || status === 'queued' ? null : ago(min) });

test('idle needs no movement for the threshold', () => {
  assert.deepEqual(kinds({}), ['idle']);
  assert.deepEqual(kinds({ updatedAt: ago(29) }), []);
  assert.deepEqual(kinds({ comments: [{ body: 'hi', createdAt: ago(5) }] }), []);
  assert.deepEqual(kinds({ runs: [run('succeeded', 10)] }), []);
  assert.deepEqual(kinds({ runs: [run('running', 200)] }), []);
  assert.deepEqual(kinds({ status: 'backlog' }), []);
  assert.deepEqual(kinds({ status: 'done' }), []);
  assert.deepEqual(kinds({ status: 'todo', blockers: [{ identifier: 'A-1', status: 'todo', completedAt: null }] }), []);
  assert.deepEqual(kinds({ hasOpenChildren: true }), []);
});

test('an Orca worker counts as movement until it ends or 4 h pass', () => {
  const launched = (min: number) => ({ body: '**Orca worker launched** (x)\n- Worker: `c`, terminal `t`, session `s1`\n- Worktree: `/w/a`', createdAt: ago(min) });
  const end = (head: string, line: string) => ({ body: `**${head}** (x)\n${line}`, createdAt: ago(40) });
  assert.equal(orcaWorkerActive([launched(100)], T0), true);
  assert.deepEqual(kinds({ comments: [launched(100)] }), []);
  assert.deepEqual(kinds({ comments: [launched(241)] }), ['idle']);
  assert.equal(orcaWorkerActive([launched(100), end('Orca worker finished', '- `c` session `s1` in `w`')], T0), false);
  assert.equal(orcaWorkerActive([launched(100), end('Orca worker finished', '- `c` session `other` in `w`')], T0), true);
  assert.equal(orcaWorkerActive([launched(100), end('Orca worker closed or not found', '- Worktree watched: `/w/a`')], T0), false);
});

test('blocked with finished blockers, and a failed last run', () => {
  const done = { identifier: 'A-1', status: 'done', completedAt: ago(20) };
  assert.deepEqual(kinds({ status: 'blocked', blockers: [done] }), ['unblocked']);
  assert.deepEqual(kinds({ status: 'blocked', blockers: [done, { identifier: 'A-2', status: 'todo', completedAt: null }] }), []);
  assert.deepEqual(kinds({ status: 'blocked' }), []);
  assert.deepEqual(kinds({ updatedAt: ago(1), runs: [run('failed', 5), run('succeeded', 90)] }), ['run_failed']);
  assert.deepEqual(kinds({ updatedAt: ago(1), runs: [run('failed', 90), run('succeeded', 5)] }), []);
});

test('marks are kept while a signal lasts, dropped when it clears, and escalate once', () => {
  const m = nextMarks({}, 'f', ['f|a|idle'], new Set(), T0);
  m['f|a|idle']!.pingedAt = T0;
  assert.equal(nextMarks(m, 'f', ['f|a|idle'], new Set(), T0 + MIN)['f|a|idle']!.pingedAt, T0);
  assert.equal(nextMarks(m, 'f', [], new Set(), T0)['f|a|idle']!.clearedAt, T0, 'kept for the grace period after it clears');
  assert.deepEqual(nextMarks(nextMarks(m, 'f', [], new Set(), T0), 'f', [], new Set(), T0 + 121 * MIN), {});
  assert.deepEqual(Object.keys(nextMarks(m, 'f', [], new Set(['a']), T0)), ['f|a|idle']);
  assert.deepEqual(Object.keys(nextMarks(m, 'g', [], new Set(), T0)), ['f|a|idle']);
  assert.equal(needsEscalation(m['f|a|idle']!, 60 * MIN, T0 + 59 * MIN), false);
  assert.equal(needsEscalation(m['f|a|idle']!, 60 * MIN, T0 + 60 * MIN), true);
  assert.equal(needsEscalation({ ...m['f|a|idle']!, escalatedAt: T0 }, 60 * MIN, T0 + 600 * MIN), false);
});

test('config defaults', () => {
  assert.deepEqual(parseConfig({ watchedFeatures: [' A-1 ', 'A-1', 3] }), { watchedFeatures: ['A-1'], idleMinutes: 30, escalateMinutes: 60, checkMinutes: 10, wakeAgentIds: [] });
});

function fake() {
  let now = T0;
  let state: WatchState | null = null;
  const log = { comments: [] as string[], wakes: [] as string[], cards: [] as string[] };
  const world = { wakeFails: false, readFails: false, comments: [] as any[], rootComments: [] as any[] };
  const task = (n: number) => ({ id: `t${n}`, identifier: `A-${n}`, title: `T${n}`, status: 'in_review', parentId: 'root', assigneeAgentId: 'dev', updatedAt: new Date(ago(47)).toISOString() });
  const ports: WatchPorts = {
    getIssue: async () => ({ id: 'root', identifier: 'A-1', title: 'Feature', status: 'in_progress', projectId: 'p' }),
    subtree: async () => ({ issues: [task(2), task(3)] }),
    comments: async (_c, id) => { if (world.readFails) throw new Error('boom'); return id === 't2' ? world.comments : id === 'root' ? world.rootComments : []; },
    runs: async () => [],
    agents: async () => [{ id: 'ceo', name: 'Chief', role: 'ceo', status: 'idle' }, { id: 'dev', name: 'Developer', role: 'engineer', status: 'idle' }],
    comment: async (_c, _i, body) => { log.comments.push(body); },
    wake: async (_c, agentId) => { if (world.wakeFails) throw new Error('paused'); log.wakes.push(agentId); },
    card: async (_c, _i, card) => { log.cards.push(card.title); },
    load: async () => (state ? structuredClone(state) : null),
    save: async (_c, s) => { state = structuredClone(s); },
    warn: () => {},
    now: () => now,
  };
  const cfg = parseConfig({ watchedFeatures: ['A-1'] });
  return { log, world, now: () => now, check: () => runStallCheck(ports, 'c', cfg), pass: (min: number) => { now += min * MIN; }, state: () => state! };
}

test('one comment and one CEO ping per stall, then one Board card', async () => {
  const f = fake();
  assert.equal(await f.check(), true);
  assert.equal(f.log.comments.length, 1);
  assert.match(f.log.comments[0]!, /^\*\*Stall watch\*\* \(automated, 2027-01-01 12:00 UTC\):\n- A-2 idle 47 min \(in_review, no run\/worker\/comment\)\. Owner: Developer\.\n- A-3 /);
  assert.deepEqual(f.log.wakes, ['ceo']);
  f.pass(5);
  assert.equal(await f.check(), false, 'not yet time');
  f.pass(5); await f.check();
  assert.equal(f.log.comments.length, 1); assert.equal(f.log.wakes.length, 1); assert.equal(f.log.cards.length, 0);
  f.pass(50); await f.check();
  assert.deepEqual(f.log.cards, ['Stall needs Board: A-2, A-3']);
  assert.match(f.log.comments[1]!, /Stall watch escalation/);
  f.pass(60); await f.check();
  assert.equal(f.log.cards.length, 1); assert.equal(f.log.comments.length, 2);
});

test('a cleared signal that comes back within 2 h is not announced again; after 2 h it is', async () => {
  const f = fake();
  await f.check();
  f.world.comments = [{ body: 'working', createdAt: new Date(T0 + 5 * MIN) }];
  f.pass(10); await f.check();
  assert.ok(f.state().marks['root|t2|idle']!.clearedAt, 'kept, marked cleared');
  f.pass(30); await f.check();
  assert.equal(f.log.comments.length, 1, 'same stall, no second comment');
  f.world.comments = [{ body: 'working', createdAt: new Date(T0 + 45 * MIN) }];
  f.pass(5); await f.check();
  f.pass(125); await f.check();
  f.world.comments = [{ body: 'working', createdAt: new Date(T0 + 170 * MIN) }];
  f.pass(1); await f.check();
  f.pass(125); await f.check();
  assert.ok(f.log.comments.some((c, i) => i > 0 && /A-2 idle/.test(c)), f.log.comments.join(' || '));
});

test('a failed wake is retried without repeating the comment, and unreadable tasks keep their marks', async () => {
  const f = fake();
  f.world.wakeFails = true;
  await f.check();
  f.world.wakeFails = false;
  f.pass(10); await f.check();
  assert.equal(f.log.comments.length, 1); assert.deepEqual(f.log.wakes, ['ceo']);
  f.world.readFails = true;
  f.pass(10); await f.check();
  assert.equal(Object.keys(f.state().marks).length, 2);
  f.world.readFails = false;
  f.pass(10); await f.check();
  assert.equal(f.log.comments.length, 1);
});

import { computeSignals as cs2, nextMarks as nm2, MIN as M2 } from '../src/stall.ts';
test('comments by the woken agents are not progress; a stall that returns within 2 h keeps its mark', () => {
  const now = 10 * 60 * M2;
  const base = { status: 'in_review', createdAt: 1, blockers: [], hasOpenChildren: false, runs: [] };
  const nudged = { ...base, updatedAt: now - 5 * M2 + 1000, comments: [{ body: 'CEO: please continue', createdAt: now - 5 * M2, authorAgentId: 'ceo' }] };
  assert.equal(cs2(nudged, 30 * M2, now, new Set(['ceo'])).length, 1, 'CEO nudge does not reset idle');
  assert.equal(cs2(nudged, 30 * M2, now, new Set()).length, 0, 'any other comment is movement');
  const key = 'f|t|idle';
  const m1 = nm2({}, 'f', [key], new Set(), now);
  m1[key]!.commentedAt = now; m1[key]!.pingedAt = now;
  const cleared = nm2(m1, 'f', [], new Set(), now + 10 * M2);
  assert.ok(cleared[key], 'kept during grace');
  const back = nm2(cleared, 'f', [key], new Set(), now + 40 * M2);
  assert.equal(back[key]!.pingedAt, now, 'escalation clock continues');
  assert.equal(nm2(cleared, 'f', [], new Set(), now + 200 * M2)[key], undefined, 'dropped after grace');
});

test('a CEO answer on the parent after the ping counts as handled: no Board card', async () => {
  const f = fake();
  await f.check();
  f.pass(20);
  f.world.rootComments = [{ body: 'Waiting for the S2 fix on purpose.', createdAt: new Date(f.now()), authorAgentId: 'ceo' }];
  f.pass(45); await f.check();
  assert.equal(f.log.cards.length, 0);
  f.world.rootComments.push({ body: 'unrelated', createdAt: new Date(f.now()), authorAgentId: 'dev' });
  f.pass(10); await f.check();
  assert.equal(f.log.cards.length, 0, 'the CEO answer still stands');
});

test('a CEO status comment just before the ping also counts as the answer', async () => {
  const f = fake();
  f.world.rootComments = [{ body: 'Slices wait for the S2 fix on purpose.', createdAt: new Date(f.now() - 2 * MIN), authorAgentId: 'ceo' }];
  await f.check();
  f.pass(65); await f.check();
  assert.equal(f.log.cards.length, 0);
});
