import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrowsingSession } from './browsingSession';
import type { Snapshot } from './window';

type Tab = Snapshot['page']['tab'];
function snapshot(tab: Tab, name = tab as string): Snapshot {
  const items = [{ id: name, title: name }];
  return {
    page: {
      schemaVersion: 1,
      publicId: 'stash',
      tab,
      curator: { username: 'owner', avatarUrl: null },
      counts: { products: 1, places: 1 },
      items,
      nextCursor: null,
    },
    slices: [{ tag: '', items }],
  };
}
function setup() {
  const calls: {
    tab: Tab;
    signal: AbortSignal;
    resolve: (value: Snapshot) => void;
    reject: (error: unknown) => void;
    depth: number;
    cursor?: string;
  }[] = [];
  const session = new BrowsingSession(
    (tab, signal, depth, _previous, cursor) =>
      new Promise<Snapshot>((resolve, reject) => {
        calls.push({ tab, signal, resolve, reject, depth, cursor });
      }),
    (err) => Number(err),
  );
  return { session, calls };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
test('selected tab first, one warm read, instant switches with independently validated responses', async () => {
  const { session, calls } = setup();
  session.select('products');
  assert.deepEqual(
    calls.map((c) => c.tab),
    ['products'],
  );
  calls[0].resolve(snapshot('products'));
  await tick();
  assert.equal(calls[1].tab, 'places');
  session.select('places');
  assert.equal(calls.length, 2);
  assert.equal(session.view('places').switching, true);
  calls[1].resolve(snapshot('places'));
  await tick();
  session.saveOffset('places', 100);
  session.select('products');
  session.select('places');
  session.select('products');
  assert.equal(calls.length, 4);
  assert.equal(session.view('products').busy, false);
  assert.equal(session.view('products').page?.tab, 'products');
  assert.equal(session.view('places').restore, 100);
  calls[3].resolve(snapshot('places', 'updated'));
  await tick();
  assert.equal(session.view('products').page?.tab, 'products');
  assert.equal(session.view('products').other?.items[0].title, 'updated');
  calls[2].resolve(snapshot('products', 'revised'));
  await tick();
  assert.equal(session.view('products').page?.items[0].title, 'revised');
});
test('loss of access from either tab clears both and prevents late reads restoring data', async () => {
  for (const status of [401, 403, 404, 409, 410]) {
    const { session, calls } = setup();
    session.select('places');
    calls[0].resolve(snapshot('places'));
    await tick();
    calls[1].resolve(snapshot('products'));
    await tick();
    session.select('products');
    session.select('places');
    calls[2].reject(status);
    await tick();
    assert.ok(calls[3].signal.aborted);
    calls[3].resolve(snapshot('places'));
    await tick();
    for (const tab of ['products', 'places'] as const) {
      assert.equal(session.view(tab).page, undefined);
      assert.equal(session.view(tab).error, status);
    }
  }
});
test('blur purges both tabs and resume must validate again, keeping numeric position only', async () => {
  const { session, calls } = setup();
  session.select('products');
  calls[0].resolve(snapshot('products'));
  await tick();
  session.saveOffset('products', 321);
  session.clear();
  assert.ok(calls[1].signal.aborted);
  session.select('products');
  assert.equal(session.view('products').page, undefined);
  assert.equal(session.view('products').restore, 321);
  calls[1].resolve(snapshot('places'));
  await tick();
  assert.equal(session.view('places').page, undefined);
  session.clear(true);
  assert.equal(session.view('products').restore, 0);
});
test('pagination during a silent check runs once after revalidation', async () => {
  const { session, calls } = setup();
  const first = snapshot('products');
  first.page.nextCursor = 'more';
  session.select('products');
  calls[0].resolve(first);
  await tick();
  session.select('products');
  void session.load('products', 'more');
  void session.load('products', 'more');
  calls[2].resolve(first);
  await tick();
  assert.equal(calls.length, 4);
  assert.equal(calls[3].cursor, 'more');
  session.clear();
});
