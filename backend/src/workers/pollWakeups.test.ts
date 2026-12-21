import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import type { SupabaseClient } from '@supabase/supabase-js';
import { schedulePoll, startPollWakeups, wakeWorker } from './pollWakeups';
import { startCreateRelay, admitCreate } from './createDispatch';
import { startOfferRecovery } from '../content-source/jobs/offerRecovery';
import { startOutboxMaterializer } from '../notifications/jobs/outboxMaterializer';
import { STALE_AFTER_SECONDS } from '../notifications/domain/policy';
import { InMemoryNotificationRepository } from '../notifications/InMemoryNotificationRepository';

const empty = { create: false, campaign: false, push: false, offer: false, outbox: false };

async function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { hints: { ...empty } as unknown, offers: 0, creates: 0 };
  const db = { rpc(name: string) {
    if (name === 'create_dispatch_admit') return Promise.resolve({data:true});
    return { abortSignal() {
      if (name === 'worker_due_hints') return {data:state.hints};
      if (name === 'find_claim_offer_retry') { state.offers++; return {data:null}; }
      if (name === 'create_dispatch_due') state.creates++;
      return {data:[]};
    }};
  }} as unknown as SupabaseClient;
  const stop = startPollWakeups(db);
  t.after(stop);
  await flush();
  return { db, state, async tick(ms = 1000) { t.mock.timers.tick(ms); await flush(); } };
}

test('an admitted Create wakes the sleeping relay without waiting for a probe', async t => {
  const { db, state, tick } = await setup(t);
  const close = startCreateRelay(db, {add: async () => { throw new Error('unexpected job'); }});
  t.after(close);
  await flush();
  await tick();
  assert.equal(state.creates, 1);
  await admitCreate(db,'id','trace');
  await flush();
  assert.equal(state.creates, 2);
  close();
  wakeWorker('create');
  await tick(16000);
  assert.equal(state.creates, 2);
});

test('due outbox work wakes the real loop, no duplicate claim on shutdown', async t => {
  const {state, tick} = await setup(t);
  const repo = new InMemoryNotificationRepository();
  const claims = t.mock.method(repo, 'claimOutbox');
  const worker = startOutboxMaterializer(repo, {pushEnabled:true});
  const recipientUserId = '3357c3b2-c374-437c-b9c4-2eb1ddcbd461';
  repo.addUser(recipientUserId);
  let pushWakeups = 0;
  t.after(schedulePoll('push', () => {pushWakeups++;}, 2000, true));
  t.after(() => worker.stop());
  await flush();
  await tick();
  assert.equal(claims.mock.callCount(), 1);
  await repo.enqueueEvent({
    eventType:'ingest.failed', idempotencyKey:'wake-test', recipientUserId, actorUserId:null,
    occurredAt:new Date().toISOString(), payload:{ingestId:'65e7f714-d221-4be5-9eb2-332bc91b7107'},
  }, STALE_AFTER_SECONDS);
  state.hints = {...empty,outbox:true};
  await tick();
  assert.equal(claims.mock.callCount(), 2);
  assert.equal(pushWakeups,1);
  assert.ok(worker.stats().lastMaterializedAt);
  assert.equal((await repo.healthSnapshot()).outboxOldestDueCreatedAt,null);
  await worker.stop();
  await tick(16000);
  assert.equal(claims.mock.callCount(), 2);
});

test('an unclaimable offer does not cause a fast retry loop', async t => {
  const {db, state, tick} = await setup(t);
  const close = startOfferRecovery(db, {retryOffers: async () => assert.fail('unexpected offer')});
  t.after(close);
  await tick();
  assert.equal(state.offers, 1);
  state.hints = {...empty,offer:true};
  await tick();
  assert.equal(state.offers, 2);
  for (let i=0;i<14;i++) await tick();
  assert.equal(state.offers, 2);
  await tick();
  assert.equal(state.offers, 3);
});

test('malformed database result wakes all sleepers and restores independent timers', async t => {
  const {state, tick} = await setup(t);
  const calls: string[] = [];
  for (const name of Object.keys(empty) as (keyof typeof empty)[]) {
    t.after(schedulePoll(name, () => calls.push(name), 2000, true));
  }
  state.hints = {create:false};
  await tick();
  assert.deepEqual(calls.sort(), Object.keys(empty).sort());
  schedulePoll('outbox', () => calls.push('fallback'), 1000, true);
  await tick();
  assert.equal(calls.at(-1),'fallback');
  state.hints = empty;
  await tick();
  t.after(schedulePoll('push', () => calls.push('recovered'), 1000, true));
  await tick();
  assert.equal(calls.at(-1),'fallback');
  wakeWorker('push');
  wakeWorker('push');
  assert.equal(calls.filter(v => v==='recovered').length,1);
});

test('full batches stay immediate, empty queues still sweep and cancellation wins', async t => {
  const {tick} = await setup(t);
  const calls: string[] = [];
  schedulePoll('campaign', () => calls.push('cancelled'), 2000, true)();
  schedulePoll('outbox', () => calls.push('sweep'), 1000, true);
  schedulePoll('push', () => calls.push('batch'), 0, false);
  await tick(0);
  assert.deepEqual(calls,['batch']);
  await tick(15000);
  assert.deepEqual(calls,['batch','sweep']);
  await tick(60000);
  assert.deepEqual(calls,['batch','sweep']);
});

test('direct inbox and campaign writes wake local sleepers only on committed work',async t=>{
  await setup(t);
  const {SupabaseNotificationRepository} = await import('../notifications/SupabaseNotificationRepository');
  let outcome='duplicate';
  const repo = new SupabaseNotificationRepository({
    rpc: async()=>({data:[{outbox_id:1,outcome}]}),
    from:()=>({insert:()=>({select:()=>({single:async()=>({data:{id:'test'}})})})}),
  } as unknown as SupabaseClient);
  const calls:string[]=[];
  t.after(schedulePoll('outbox',()=>calls.push('outbox'),1000,true));
  t.after(schedulePoll('campaign',()=>calls.push('campaign'),2000,true));
  const event = {eventType:'ingest.failed' as const,idempotencyKey:'test',recipientUserId:'fixture',
    actorUserId:null,occurredAt:new Date().toISOString(),payload:{ingestId:'fixture'}};
  await repo.enqueueEvent(event,STALE_AFTER_SECONDS);
  assert.deepEqual(calls,[]);
  outcome='enqueued';
  await repo.enqueueEvent(event,STALE_AFTER_SECONDS);
  await repo.insertCampaign({name:'test',title:'test',body:'test',deepLink:'/test',audience:'all_active',occurredAt:event.occurredAt});
  assert.deepEqual(calls,['outbox','campaign']);
});

test('session configuration requires verified TLS and rejects transaction poolers', async()=>{
  const {sessionConfig}=await import('./workerSession');
  const config=sessionConfig('postgres://u:p@host:5432/postgres?sslmode=disable');
  assert.ok(config.ssl && typeof config.ssl==='object' && config.ssl.rejectUnauthorized);
  assert.throws(()=>sessionConfig('postgres://u:p@host:6543/postgres'));
});
