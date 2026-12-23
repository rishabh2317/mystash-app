import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFindHistoryController } from './findHistoryController';
import { createFindDetailController } from './findDetailController';
import { findFixture, findDetailFixture } from '@/src/ui/findTestFixtures';
import { FindApiError } from '@/src/services/findClient';
import type { FindItem, FindOwnedPage } from '@/src/services/findClient';
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
const counts = { all: 1205, processing: 10, completed: 1190, attention: 5, saved: 999 };
const page = (items: FindItem[], cursor: string | null = null, ownerId = 'owner'): FindOwnedPage => ({ items, nextCursor: cursor, counts, ownerId });
function timers() { let index = 0; const jobs = new Map<number, () => void>(); return { jobs, schedule(fn: () => void) { jobs.set(++index,fn); return index; }, cancel(id: unknown) { jobs.delete(id as number); } }; }
test('history keeps older pages, authoritative counts, reclassification and its existing cursor during polling', async () => {
  const head = findFixture(1,'processing'), old = findFixture(99,'processing'), timer = timers(); let complete = false;
  const controller = createFindHistoryController({ list: async options => options?.cursor ? page([old], 'older') : page([head], 'first'),
    batch: async () => ({ items: [head,old], unavailableIds: [] }), refreshLoaded: async rows => rows.map(item => complete && item.id === old.id ? { ...item, outcome: { ...item.outcome, category: 'completed', extractionActive: false, stashSync: 'complete' } } : item) }, timer);
  controller.configure('owner','processing'); controller.setActive(true); await flush();
  assert.equal(controller.getState().counts?.all,1205); await controller.loadMore();
  assert.equal(controller.getState().items.length,2); complete = true; await controller.refresh(false);
  assert.deepEqual(controller.getState().items.map(item => item.id),[head.id]); assert.equal(controller.getState().cursor,'older');
  controller.setActive(false); assert.equal(timer.jobs.size,0);
});
test('filter changes and account switches fence late responses and clear private records immediately', async () => {
  const first = deferred<FindOwnedPage>(); let calls = 0;
  const controller = createFindHistoryController({ list: async () => ++calls === 1 ? first.promise : page([findFixture(2)],null,'other'), batch: async () => ({ items: [],unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  controller.configure('owner','completed'); controller.setActive(true); controller.configure('other','completed'); await flush();
  first.resolve(page([findFixture(1)])); await flush();
  assert.equal(controller.getState().owner,'other'); assert.deepEqual(controller.getState().items.map(item => item.id),[findFixture(2).id]);
  controller.configure(null,'completed'); assert.deepEqual(controller.getState().items,[]); assert.equal(controller.getState().counts,null);
});
test('status switches retain same-source counts while source and owner switches invalidate them', async () => {
  const pending = deferred<FindOwnedPage>(); let calls = 0;
  const controller = createFindHistoryController({ list: async () => ++calls === 1 ? page([findFixture(1)]) : pending.promise,
    batch: async () => ({ items: [], unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  controller.configure('owner', 'completed', 'youtube'); controller.setActive(true); await flush();
  controller.configure('owner', 'processing', 'youtube');
  assert.deepEqual(controller.getState().counts, counts);
  assert.deepEqual(controller.getState().items, []);
  assert.equal(controller.getState().loaded, false);
  controller.configure('owner', 'processing', 'image');
  assert.equal(controller.getState().counts, null);
  controller.configure('other', 'processing', 'youtube');
  assert.equal(controller.getState().counts, null);
  controller.setActive(false); pending.resolve(page([findFixture(2)])); await flush();
  assert.equal(controller.getState().counts, null);
});
test('rapid source and status changes publish only the final scoped page', async () => {
  const youtube = deferred<FindOwnedPage>(), image = deferred<FindOwnedPage>();
  const requests: string[] = [];
  const controller = createFindHistoryController({ list: async options => {
    requests.push(`${options?.source}/${options?.filter}`);
    return options?.source === 'youtube' ? youtube.promise : options?.source === 'image' ? image.promise : page([findFixture(3)], null);
  }, batch: async () => ({ items: [], unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  controller.configure('owner','completed','youtube'); controller.setActive(true);
  controller.configure('owner','processing','image');
  assert.deepEqual(controller.getState().items, []);
  assert.equal(controller.getState().counts, null);
  controller.configure('owner','completed','web'); await flush();
  youtube.resolve(page([findFixture(1)])); image.resolve(page([findFixture(2)])); await flush();
  assert.equal(controller.getState().source, 'web');
  assert.equal(controller.getState().filter, 'completed');
  assert.deepEqual(controller.getState().items.map(item => item.id), [findFixture(3).id]);
  assert.ok(requests.includes('youtube/completed'));
  assert.ok(requests.includes('web/completed'));
  controller.configure('other','all','all');
  assert.equal(controller.getState().items.length, 0);
  assert.equal(controller.getState().counts, null);
});
test('list filter changes do not refetch or reset the separate Activity reader', async () => {
  let activityRequests = 0, listRequests = 0;
  const activity = createFindHistoryController({ list: async () => { activityRequests++; return page([findFixture(1,'processing')]); },
    batch: async () => ({ items: [], unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  const list = createFindHistoryController({ list: async () => { listRequests++; return page([findFixture(2,'completed')]); },
    batch: async () => ({ items: [], unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  activity.configure('owner','processing'); activity.setActive(true);
  list.configure('owner','all'); list.setActive(true); await flush();
  const activityId=activity.getState().items[0].id, originalRequests=activityRequests;
  list.configure('owner','completed','youtube'); await flush();
  list.configure('owner','attention','image'); await flush();
  assert.equal(activityRequests,originalRequests);
  assert.equal(activity.getState().items[0].id,activityId);
  assert.equal(listRequests,3);
});
test('a newer refresh wins over an in-flight page and duplicate page requests are bounded', async () => {
  const more = deferred<FindOwnedPage>(); let pages = 0;
  const controller = createFindHistoryController({ list: async options => options?.cursor ? (pages++,more.promise) : page([findFixture(1)],'cursor'), batch: async () => ({ items: [findFixture(1)],unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  controller.configure('owner','completed'); controller.setActive(true); await flush();
  const loading = controller.loadMore(); void controller.loadMore(); await controller.refresh();
  more.resolve(page([findFixture(99)])); await loading;
  assert.equal(pages,1); assert.equal(controller.getState().items.length,1); assert.equal(controller.getState().loadingMore,false);
});
test('focus refresh updates terminal records hidden or removed on another device without losing other pages', async () => {
  const a = findFixture(1), b = findFixture(20), timer = timers(); let hide = false;
  const controller = createFindHistoryController({ list: async options => options?.cursor ? page([b],null) : page([a],'next'), batch: async ids => ({ items: hide ? [a] : [a,b], unavailableIds: hide ? ids.filter(id => id === b.id) : [] }), refreshLoaded: async rows => rows }, timer);
  controller.configure('owner','completed'); controller.setActive(true); await flush(); await controller.loadMore();
  controller.setActive(false); hide = true; controller.setActive(true); await flush();
  assert.deepEqual(controller.getState().items.map(item => item.id),[a.id]);
});
test('refresh errors preserve history and report a recoverable error instead of false emptiness', async () => {
  let offline = false;
  const controller = createFindHistoryController({ list: async () => { if (offline) throw new Error('offline'); return page([findFixture()]); }, batch: async () => ({ items: [findFixture()],unavailableIds: [] }), refreshLoaded: async rows => rows }, timers());
  controller.configure('owner','completed'); controller.setActive(true); await flush(); offline = true; await controller.refresh();
  assert.equal(controller.getState().items.length,1); assert.match(controller.getState().error!,/connection/);
});
test('detail serializes actions, reloads authoritative memberships, and keeps an uncertain outcome visible', async () => {
  let data = findDetailFixture(), changed = 0; const write = deferred<void>();
  const controller = createFindDetailController({ detail: async () => data },timers(),() => { changed++; });
  controller.configure('owner',data.id); controller.setActive(true); await flush();
  const save = controller.run('product',async () => { await write.promise; data = { ...data,products: data.products.map(p => ({ ...p,saved: false,removed: true })) }; });
  assert.equal(await controller.run('double',async () => { throw Error('should not run'); }),false);
  write.resolve(); assert.equal(await save,true); assert.equal(controller.getState().data?.products[0].saved,false); assert.equal(changed,1);
  assert.equal(await controller.run('restore',async () => { throw new FindApiError('changed',409); }),false); assert.match(controller.getState().actionError!,/changed/);
});
test('detail responses and mutation acknowledgements never cross blur or account boundaries', async () => {
  const first = deferred<ReturnType<typeof findDetailFixture>>(); let calls = 0;
  const controller = createFindDetailController({ detail: async () => ++calls === 1 ? first.promise : findDetailFixture() },timers());
  controller.configure('owner','one'); controller.setActive(true); controller.setActive(false); first.resolve(findDetailFixture()); await flush();
  assert.equal(controller.getState().data,null); controller.configure(null,'one'); assert.equal(controller.getState().loaded,false);
});
test('a missing deep-link identity ends loading without starting a request', async () => {
  const controller = createFindDetailController({ detail: async () => { throw Error('should not request'); } },timers());
  controller.configure('owner',''); controller.setActive(true); await flush();
  assert.equal(controller.getState().loaded,true); assert.equal(controller.getState().notFound,true);
});

test('URL capture validates input, sends one owner-bound request, and confirms only durable acceptance', async () => {
  const { createFindCaptureController } = await import('./findCaptureController');
  const pending = deferred<{ importId: string; created: boolean }>(); let calls = 0;
  const controller = createFindCaptureController(async (text,owner) => { calls++; assert.equal(owner,'owner'); assert.match(text,/youtube/); return pending.promise; });
  controller.configure('owner'); controller.setActive(true); controller.setInput('not a link'); await controller.submit(); assert.equal(calls,0); assert.ok(controller.getState().error);
  controller.setInput('https://www.youtube.com/shorts/abcdefghijk'); const sending = controller.submit(); await controller.submit(); assert.equal(calls,1);
  pending.resolve({ importId: findFixture().id,created: false }); await sending;
  assert.equal(controller.getState().ack?.created,false); assert.equal(controller.getState().input,'');
});
test('offline capture keeps its text and account/foreground changes cannot claim a stale acknowledgement', async () => {
  const { createFindCaptureController } = await import('./findCaptureController');
  const pending = deferred<{ importId: string; created: boolean }>();
  const controller = createFindCaptureController(async () => pending.promise); controller.configure('A'); controller.setActive(true);
  controller.setInput('https://example.com/product'); const send = controller.submit(); controller.configure('B');
  pending.resolve({ importId: findFixture().id,created: true }); await send;
  assert.equal(controller.getState().ack,null); assert.equal(controller.getState().input,'');
  const offline = createFindCaptureController(async () => { throw Error('offline'); }); offline.configure('A'); offline.setActive(true);
  offline.setInput('https://example.com/product'); await offline.submit(); assert.equal(offline.getState().input,'https://example.com/product'); assert.equal(offline.getState().ack,null);
});
test('durably queued URL acknowledgement remains distinct from server acceptance and repeated taps enqueue once',async()=>{
  const {createFindCaptureController}=await import('./findCaptureController');let calls=0;
  const controller=createFindCaptureController(async()=>{calls++;return{captureId:findFixture().id,created:true};});controller.configure('owner');controller.setActive(true);controller.setInput('https://example.com/product');
  await Promise.all([controller.submit(),controller.submit()]);assert.equal(calls,1);assert.equal(controller.getState().ack?.local,true);assert.equal(controller.getState().input,'');
});

test('an acceptance during an empty in-flight read immediately appears in Processing and survives the stale response', async () => {
  const stale = deferred<FindOwnedPage>(), accepted = deferred<FindOwnedPage>();
  let calls = 0;
  const controller = createFindHistoryController({
    list: async () => ++calls === 1 ? stale.promise : accepted.promise,
    batch: async () => ({ items: [], unavailableIds: [] }), refreshLoaded: async rows => rows,
  }, timers());
  controller.configure('owner', 'processing', 'image');
  controller.setActive(true);
  const item = { ...findFixture(1, 'processing'), sourceType: 'image' as const };
  controller.received({owner:'owner', id:item.id, sourceType:'image', created:true});
  assert.equal(controller.getState().items[0].id, item.id);
  stale.resolve(page([])); await flush();
  assert.equal(controller.getState().items[0].id, item.id);
  accepted.resolve(page([item])); await flush();
  assert.deepEqual(controller.getState().items, [item]);
  controller.setActive(false);
});

test('several native notifications during an idle history read trigger one follow-up read', async () => {
  const stale = deferred<FindOwnedPage>();
  const item = findFixture(1, 'processing');
  let calls = 0;
  const controller = createFindHistoryController({
    list: async () => ++calls === 1 ? stale.promise : page([item]),
    batch: async () => ({ items: [], unavailableIds: [] }), refreshLoaded: async rows => rows,
  }, timers());
  controller.configure('owner','processing'); controller.setActive(true);
  void controller.refresh(); void controller.refresh();
  stale.resolve(page([])); await flush();
  assert.equal(calls, 2);
  assert.deepEqual(controller.getState().items, [item]);
  controller.setActive(false);
});

test('filter changes and three page appends do not invalidate cart membership',async()=>{
  const observe=(await import('./findCartChanges')).findCartChanges();
  const rows=Array.from({length:80},(_,i)=>findFixture(i+1));
  assert.equal(observe('a',rows.slice(0,20)),false);
  assert.equal(observe('a',[rows[20]]),false);
  for(const end of [40,60,80])assert.equal(observe('a',rows.slice(0,end)),false);
  const changed={...rows[2],outcome:{...rows[2].outcome,savedProducts:rows[2].outcome.savedProducts+1}};
  assert.equal(observe('a',[changed]),true);
  assert.equal(observe('a',[changed]),false);
  assert.equal(observe('b',[rows[2]]),false);
});

test('returning to an expanded filter restores rows, cursor and offset only for the same owner', async () => {
  const controller = createFindHistoryController({
    list: async input => input?.cursor ? page([findFixture(2)], 'tail') : page([findFixture(1)], 'next'),
    batch: async () => ({items: [], unavailableIds: []}), refreshLoaded: async rows => rows,
  }, timers());
  controller.configure('owner','all'); controller.setActive(true); await flush(); await controller.loadMore();
  controller.trackViewport('owner','all','all',360);
  controller.configure('owner','processing'); controller.configure('owner','all');
  assert.equal(controller.getState().cursor,'tail');
  assert.equal(controller.getState().items.length,2);
  assert.equal(controller.scrollOffset(),360);
  controller.configure('other','all'); controller.configure('owner','all');
  assert.equal(controller.getState().items.length,0);
  assert.equal(controller.scrollOffset(),0);
  controller.setActive(false);
});

test('two seven-page filters restore their viewport and only revalidate visible ids on return', async () => {
  const batches: string[][] = [];
  const controller = createFindHistoryController({
    list: async input => {
      const start = Number(input?.cursor ?? 0);
      const items = Array.from({ length: 20 }, (_, i) => findFixture(start + i + 1));
      return page(items, String(start + 20));
    },
    batch: async ids => { batches.push(ids); return { items: [], unavailableIds: [] }; },
    refreshLoaded: async rows => rows,
  }, timers());
  for (const source of ['all', 'youtube'] as const) {
    controller.configure('owner', 'all', source);
    controller.setActive(true);
    await flush();
    for (let i = 0; i < 6; i++) await controller.loadMore();
    assert.equal(controller.getState().items.length, 140);
    controller.trackViewport('owner', 'all', source, 4200, [findFixture(101).id]);
  }
  controller.configure('owner', 'all', 'all');
  assert.equal(controller.scrollOffset(), 4200);
  assert.equal(controller.getState().items.length, 140);
  assert.equal(controller.getState().cursor, '140');
  await flush();
  assert.deepEqual(batches.at(-1), [findFixture(101).id]);
  controller.configure('other', 'all', 'all');
  assert.equal(controller.getState().items.length, 0);
  controller.setActive(false);
});

test('a queued callback from an old owner or filter cannot replace the active scroll position', () => {
  const controller = createFindHistoryController({
    list: async () => page([]), batch: async () => ({items:[],unavailableIds:[]}), refreshLoaded: async rows=>rows,
  },timers());
  controller.configure('first','all');
  const previousOwner = () => controller.trackViewport('first','all','all',900,['old']);
  controller.configure('second','all');
  const previousFilter = () => controller.trackViewport('second','all','all',800,['old-filter']);
  controller.configure('second','processing');
  controller.trackViewport('second','processing','all',42,['active']);
  previousOwner();
  previousFilter();
  assert.equal(controller.scrollOffset(),42);
});

test('Find history retries the failed cursor and drops cached rows when access is lost', async () => {
  const cursors: (string | undefined | null)[] = [];
  let denied = false;
  const controller = createFindHistoryController({
    list: async options => {
      if (denied) throw new FindApiError('forbidden', 403);
      cursors.push(options?.cursor);
      if (cursors.length === 2) throw new TypeError('Network request failed');
      return options?.cursor ? page([findFixture(2)]) : page([findFixture(1)], 'next');
    }, batch: async () => ({items:[],unavailableIds:[]}), refreshLoaded: async rows => rows,
  }, timers());
  controller.configure('owner','completed');
  controller.setActive(true);
  await flush();
  await controller.loadMore();
  assert.equal(controller.getState().items.length, 1);
  assert.match(controller.getState().moreError!, /connection/);
  await controller.loadMore();
  assert.deepEqual(cursors.slice(1), ['next','next']);
  assert.equal(controller.getState().items.length, 2);
  assert.equal(controller.getState().moreError, null);
  denied = true;
  await controller.refresh();
  assert.deepEqual(controller.getState().items, []);
  assert.equal(controller.getState().counts, null);
  assert.match(controller.getState().error!, /access/);
});
