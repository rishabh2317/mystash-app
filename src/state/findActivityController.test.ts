import { notifyFindReceived, takeFindReceipts } from '../services/findActivityEvents';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFindActivityController, selectFindActivityCards } from './findActivityController';
import { findFixture } from '../ui/findTestFixtures';
import type { FindItem, FindOwnedPage } from '../services/findClient';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const counts = {all: 8, processing: 4, completed: 3, attention: 1, saved: 3};
const page = (items: FindItem[], ownerId = 'A'): FindOwnedPage => ({items, ownerId, counts, nextCursor: null});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}
const noBatch = async () => { throw new Error('Unexpected receipt lookup'); };
function setup() {
  let rows: FindItem[] = [], owner = 'A', failure: string | null = null;
  const reads: {filter?: string; limit?: number}[] = [];
  const jobs = new Map<number, {fn: () => void; ms: number}>();
  let index = 0;
  const controller = createFindActivityController({
    batch: noBatch,
    async list(options) {
      reads.push(options!);
      if (failure === options?.filter) throw new Error('offline');
      return page(rows.filter(item => item.outcome.category === options?.filter).slice(0, options?.limit), owner);
    },
  }, {
    schedule(fn, ms) { jobs.set(++index, {fn, ms}); return index; },
    cancel(handle) { jobs.delete(handle as number); },
  });
  controller.configure(owner);
  return {controller, reads, jobs, rows(value: FindItem[]) {rows = value;},
    account(value: string) { owner = value; controller.configure(value); },
    fail(value: string | null) { failure = value; }};
}
const ids = (items: FindItem[]) => items.map(item => item.id);

test('every processing count fills at most three slots with the newest processing then completed Finds', () => {
  for (let processing = 0; processing <= 6; processing++) {
    for (let completed = 0; completed <= 6; completed++) {
      const active = Array.from({length: processing}, (_,i) => findFixture(10+i, 'processing'));
      const done = Array.from({length: completed}, (_,i) => findFixture(1+i));
      const input = [...done, findFixture(99,'attention'), ...active].reverse();
      const copy = [...input];
      assert.deepEqual(ids(selectFindActivityCards(input)), ids([...active, ...done].slice(0,3)));
      assert.deepEqual(input, copy);
    }
  }
});
test('deduplicates transitions, excludes review and orders timestamp ties deterministically', () => {
  const active = findFixture(1,'processing'), done = findFixture(1);
  assert.deepEqual(selectFindActivityCards([active, done]), [done]);
  const a = findFixture(2), b = {...findFixture(3), createdAt: a.createdAt};
  assert.deepEqual(ids(selectFindActivityCards([a,b,a])), ids([b,a]));
  assert.deepEqual(selectFindActivityCards([findFixture(1,'attention')]), []);
});
test('bounded reads publish three cards and poll while active, including an idle dashboard', async () => {
  const f = setup();
  f.rows([findFixture(5,'processing'),findFixture(1),findFixture(2),findFixture(3)]);
  f.controller.setActive(true); await flush();
  assert.deepEqual(ids(f.controller.getState().items),ids([findFixture(5),findFixture(1),findFixture(2)]));
  assert.deepEqual(f.reads,[{filter:'processing',limit:3},{filter:'completed',limit:3}]);
  assert.equal([...f.jobs.values()][0].ms,3000);
  f.rows([findFixture(1),findFixture(2),findFixture(3)]);
  await f.controller.refresh();
  assert.equal([...f.jobs.values()][0].ms,20000);
  f.controller.setActive(false);assert.equal(f.jobs.size,0);
  const calls=f.reads.length;await f.controller.refresh();assert.equal(f.reads.length,calls);
});
test('completions, new work, removal, and review reclassification refill from authoritative heads', async () => {
  const f=setup();f.rows([findFixture(1,'processing'),findFixture(2,'processing'),findFixture(3),findFixture(4)]);
  f.controller.setActive(true);await flush();
  f.rows([findFixture(1),findFixture(2,'attention'),findFixture(3),findFixture(4)]);
  await f.controller.refresh();assert.deepEqual(ids(f.controller.getState().items),ids([findFixture(1),findFixture(3),findFixture(4)]));
  f.rows([findFixture(7,'processing'),findFixture(3),findFixture(4)]);
  await f.controller.refresh();assert.deepEqual(ids(f.controller.getState().items),ids([findFixture(7),findFixture(3),findFixture(4)]));
});
test('a failed completed read preserves confirmed new work and prior completed cards until recovery', async () => {
  const f=setup();f.rows([findFixture(1)]);f.controller.setActive(true);await flush();
  const prior=f.controller.getState().items;
  f.rows([findFixture(2,'processing')]);f.fail('completed');await f.controller.refresh();
  assert.deepEqual(ids(f.controller.getState().items),[findFixture(2).id,...ids(prior)]);assert.ok(f.controller.getState().error);
  assert.equal([...f.jobs.values()][0].ms,3000);
  f.fail(null);await f.controller.refresh();assert.equal(f.controller.getState().error,null);
  assert.equal(f.controller.getState().items[0].id,findFixture(2).id);
});
test('initial failure is recoverable without presenting a successful empty result', async () => {
  const f=setup();f.fail('processing');f.controller.setActive(true);await flush();
  assert.equal(f.controller.getState().loaded,true);assert.ok(f.controller.getState().error);
  assert.deepEqual(f.controller.getState().items,[]);
  f.fail(null);f.rows([findFixture(1)]);await f.controller.refresh();assert.equal(f.controller.getState().items.length,1);
});
test('a completion between the two reads replaces the processing version without duplicate slots', async () => {
  const controller=createFindActivityController({batch:noBatch,list:async options=>page(options?.filter==='processing'?
    [findFixture(1,'processing')]:[findFixture(1),findFixture(2),findFixture(3)])},
    {schedule(){return 1;},cancel(){}});
  controller.configure('A');controller.setActive(true);await flush();
  assert.deepEqual(controller.getState().items.map(x=>x.outcome.category),['completed','completed','completed']);
});
test('account switches and blur fence late responses, clear timers and prevent private data leakage', async () => {
  const delayed=deferred<FindOwnedPage>();let call=0;
  const c=createFindActivityController({batch:noBatch,list:async()=>++call===1?delayed.promise:page([findFixture(2)],'B')},{schedule(){return 1;},cancel(){}});
  c.configure('A');c.setActive(true);c.configure('B');
  assert.deepEqual(c.getState().items,[]);await flush();
  delayed.resolve(page([findFixture(1,'processing')]));await flush();
  assert.equal(c.getState().owner,'B');assert.deepEqual(ids(c.getState().items),[findFixture(2).id]);
  c.configure(null);assert.deepEqual(c.getState().items,[]);assert.equal(c.getState().counts,null);
  const late=deferred<FindOwnedPage>();
  const blurred=createFindActivityController({batch:noBatch,list:()=>late.promise},{schedule(){throw Error('must not poll');},cancel(){}});
  blurred.configure('A');blurred.setActive(true);blurred.setActive(false);
  late.resolve(page([findFixture(1)]));await flush();assert.deepEqual(blurred.getState().items,[]);
});
test('wrong-owner pages reject the snapshot and remain retryable', async () => {
  for(const bad of ['processing','completed']){
    const c=createFindActivityController({batch:noBatch,list:async options=>page([findFixture(1)],options?.filter===bad?'B':'A')},
      {schedule(){return 1;},cancel(){}});
    c.configure('A');c.setActive(true);await flush();
    assert.deepEqual(ids(c.getState().items),bad==='processing'?[]:[findFixture(1).id]);assert.ok(c.getState().error);
  }
});
test('receipt fences in-flight reads; duplicate receipts never invent processing', async () => {
  const late=deferred<FindOwnedPage>();let call=0;
  const c=createFindActivityController({batch:noBatch,list:async options=>++call===1?late.promise:
    page(options?.filter==='processing'?[findFixture(2,'processing')]:[findFixture(3)])},{schedule(){return 1;},cancel(){}});
  c.configure('A');c.setActive(true);
  c.received({owner:'B',id:findFixture(99).id,created:true});assert.deepEqual(c.getState().items,[]);
  c.received({owner:'A',id:findFixture(2).id,created:true});
  assert.equal(c.getState().items[0].id,findFixture(2).id);
  await flush();late.resolve(page([findFixture(1)]));await flush();
  assert.deepEqual(ids(c.getState().items),ids([findFixture(2),findFixture(3)]));
  c.received({owner:'A',id:findFixture(3).id,created:false});
  assert.equal(c.getState().items.find(x=>x.id===findFixture(3).id)?.outcome.category,'completed');
});
test('overlapping refresh requests coalesce and latest work gets one follow-up snapshot', async () => {
  const late=deferred<FindOwnedPage>();let calls=0;
  const c=createFindActivityController({batch:noBatch,list:async()=>++calls===1?late.promise:page([])},{schedule(){return 1;},cancel(){}});
  c.configure('A');c.setActive(true);
  await Promise.all([c.refresh(),c.refresh(),c.refresh()]);assert.equal(calls,1);
  late.resolve(page([]));await flush();assert.equal(calls,4);
});


test('accepted card renders before either list resolves and survives a stale filtered snapshot', async () => {
  const snapshot = deferred<FindOwnedPage>();
  const processing = findFixture(2,'processing');
  const checked: string[][] = [];
  const c = createFindActivityController({
    list: async () => snapshot.promise,
    batch: async (requested, owner) => {
      assert.equal(owner, 'A');
      checked.push(requested);
      return { items: [processing], unavailableIds: [] };
    },
  }, {schedule(){return 1;}, cancel(){}});
  c.configure('A');
  c.setActive(true);
  c.received({owner:'A',id:processing.id,created:true});
  assert.equal(c.getState().loaded,true);
  assert.deepEqual(ids(c.getState().items),[processing.id]);
  snapshot.resolve(page([]));
  await flush();
  assert.deepEqual(checked,[[processing.id]]);
  assert.deepEqual(c.getState().items,[processing]);
  await c.refresh();
  assert.deepEqual(c.getState().items,[processing]);
  assert.equal(checked.length,2);
});

test('processing head is visible while the completed request is still pending', async () => {
  const completed = deferred<FindOwnedPage>();
  const processing = findFixture(1,'processing');
  const c = createFindActivityController({
    list: async opts => opts?.filter === 'processing' ? page([processing]) : completed.promise,
    batch: noBatch,
  }, {schedule(){return 1;}, cancel(){}});
  c.configure('A'); c.setActive(true);
  await flush();
  assert.equal(c.getState().loaded,true);
  assert.deepEqual(c.getState().items,[processing]);
  completed.resolve(page([findFixture(2)]));
  await flush();
  assert.equal(c.getState().items.length,2);
});

test('background acceptance is replayed once on Find focus, only for its owner', () => {
  notifyFindReceived({owner:'A',id:'accepted',created:true});
  notifyFindReceived({owner:'A',id:'accepted',created:false});
  assert.deepEqual(takeFindReceipts('B'),[]);
  assert.deepEqual(takeFindReceipts('A'),[{owner:'A',id:'accepted',created:true}]);
  assert.deepEqual(takeFindReceipts('A'),[]);
});
