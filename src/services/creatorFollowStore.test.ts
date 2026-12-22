import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EngagementStore } from './engagementStore';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(overrides: Partial<ConstructorParameters<typeof EngagementStore>[1]> = {}) {
  const writes: boolean[] = [], errors: unknown[] = [];
  const store = new EngagementStore('owner', {
    read: async () => false,
    write: async (_, next) => { writes.push(next); },
    failed: error => errors.push(error),
    activated: () => {},
    ...overrides,
  });
  return {store, writes, errors};
}

test('two screens share one status read and receive the same final state across remounts', async () => {
  let reads=0;
  const {store} = fixture({read: async () => { reads++; return true; }});
  let discover=0, profile=0;
  const close = store.subscribe('c', () => discover++);
  store.subscribe('c', () => profile++);
  await Promise.all([store.refresh('c'), store.refresh('c')]);
  assert.equal(reads,1);
  const pending = store.toggle('c');
  assert.deepEqual(store.snapshot('c'), {active:false,pending:true,delta:-1});
  assert.equal(discover,profile);
  close();
  await pending;
  await store.refresh('c');
  assert.equal(reads,1);
  assert.equal(profile,discover+1);
  assert.deepEqual(store.snapshot('c'),{active:false,pending:false,delta:-1});
});

test('stale discovery reads and Following pages cannot undo newer taps',async()=>{
  const stale=deferred<boolean>();
  const {store}=fixture({read:()=>stale.promise});
  const read=store.refresh('c');
  const version=store.version;
  store.seedActive(['c'],version);
  await store.toggle('c');
  stale.resolve(true);
  await read;
  store.seedActive(['c'],version);
  assert.equal(store.snapshot('c').active,false);
});

test('a tap during the first request queues the latest intent without concurrent writes',async()=>{
  const first=deferred<void>();
  const writes:boolean[]=[];
  let lists=0;
  const {store}=fixture({write:async(_,value)=>{
    writes.push(value);
    if(writes.length===1)await first.promise;
  }});
  store.onMembershipChange(()=>lists++);
  await store.refresh('c');
  const pending=store.toggle('c');
  await Promise.resolve();
  store.toggle('c'); store.toggle('c'); store.toggle('c');
  assert.deepEqual(writes,[true]);
  assert.equal(store.snapshot('c').active,false);
  first.resolve();
  await pending;
  assert.deepEqual(writes,[true,false]);
  assert.deepEqual(store.snapshot('c'),{active:false,pending:false,delta:0});
  assert.equal(lists,1);
});

test('a tap during reconciliation survives a late response',async()=>{
  const read=deferred<boolean>(), started=deferred<void>();
  const writes:boolean[]=[];
  const {store,errors}=fixture({
    read:()=>{started.resolve();return read.promise;},
    write:async(_,target)=>{writes.push(target);if(!target)throw Error('lost response');},
  });
  store.seedActive(['c'],0);
  const pending=store.toggle('c');
  await started.promise;
  store.toggle('c');
  read.resolve(false);
  await pending;
  assert.deepEqual(writes,[false,true]);
  assert.deepEqual(store.snapshot('c'),{active:true,pending:false,delta:0});
  assert.equal(errors.length,0);
});

test('failed status reads stay unknown, retry works, and a failed write rolls back once',async()=>{
  let unavailable=true;
  const {store,errors}=fixture({read:async()=>{if(unavailable)throw Error();return true;},write:async()=>{throw Error();}});
  await store.refresh('c');
  assert.equal(store.snapshot('c').active,undefined);
  unavailable=false;
  await store.toggle('c');
  await store.toggle('c');
  assert.deepEqual(store.snapshot('c'),{active:true,pending:false,delta:0});
  assert.equal(errors.length,1);
});

test('blocking invalidates in-flight writes and sessions never share state',async()=>{
  const write=deferred<void>();
  const {store}=fixture({write:()=>write.promise});
  const other=fixture().store;
  await store.refresh('c');
  const wait=store.toggle('c');
  await Promise.resolve();
  store.blocked('c');
  write.resolve();
  await wait;
  assert.equal(store.snapshot('c').active,false);
  assert.equal(other.snapshot('c').active,undefined);
  assert.equal(store.snapshot('other').active,undefined);
});

test('rapid opposing taps cancel before dispatch and self-follow is ignored',async()=>{
  const {store,writes}=fixture();
  await store.refresh('c');
  await Promise.all([store.toggle('c'),store.toggle('c'),store.set('owner',true)]);
  assert.deepEqual(writes,[]);
  assert.equal(store.snapshot('c').active,false);
});

test('1000 interleaved taps across eight creators and three surfaces converge on the last intent',async()=>{
  let seed = 43;
  const random = (limit:number) => {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * limit);
  };
  const ids=Array.from({length:8},(_,i)=>String(i));
  const expected=new Map(ids.map(id=>[id,false]));
  const server=new Map(expected);
  const inFlight=new Set<string>();
  let overlaps=0;
  const {store,errors}=fixture({write:async(id,value)=>{
    if(inFlight.has(id)) overlaps++;
    inFlight.add(id);
    for(let n=random(8);n>=0;n--)await Promise.resolve();
    server.set(id,value);
    inFlight.delete(id);
  }});
  const screens=Array.from({length:3},()=>new Map<string,boolean | undefined>());
  for(const id of ids) {
    for(const screen of screens)store.subscribe(id,()=>screen.set(id,store.snapshot(id).active));
    await store.refresh(id);
  }
  const pending: Promise<void>[]=[];
  for(let i=0;i<1000;i++) {
    const id=ids[random(ids.length)];
    const visible=screens[random(screens.length)].get(id);
    assert.equal(visible,expected.get(id));
    expected.set(id,!visible);
    pending.push(store.toggle(id));
    if(random(4)===0)pending.push(store.refresh(id));
    for(let n=random(4);n>0;n--)await Promise.resolve();
  }
  await Promise.all(pending);
  assert.deepEqual(errors,[]);
  assert.equal(overlaps,0);
  assert.deepEqual(server,expected);
  for(const screen of screens)assert.deepEqual(screen,expected);
  for(const id of ids)assert.equal(store.snapshot(id).pending,false);
});

test('a lost response after a successful commit does not repeat the follow or alert',async()=>{
  let writes=0;
  const {store,errors}=fixture({write: async()=>{writes++;throw Error('timeout');},read:async()=>true});
  await store.set('c',true);
  assert.equal(writes,1);
  assert.deepEqual(errors,[]);
  assert.equal(store.snapshot('c').active,true);
});

test('batch membership seeds positive and negative state without extra reads or overriding a later toggle', async()=>{
  const ack = deferred<void>();
  let reads=0;
  const {store}=fixture({read:async()=>{reads++;return false;},write:()=>ack.promise});
  const start=store.version;
  store.seedMembership('a',true,start);
  store.seedMembership('b',false,start);
  await Promise.all([store.refresh('a'),store.refresh('b')]);
  assert.equal(reads,0);
  assert.equal(store.snapshot('a').active,true);
  assert.equal(store.snapshot('b').active,false);
  const before=store.version;
  const follow=store.toggle('b');
  store.seedMembership('b',false,store.version);
  assert.equal(store.snapshot('b').active,true);
  ack.resolve();
  await follow;
  store.seedMembership('b',false,before);
  assert.equal(store.snapshot('b').active,true);
});
