import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EngagementStore } from './engagementStore';
import { requestFeedReload } from './feedRefresh';

// Exercise the actual client without constructing an Expo authentication client.
const supabasePath = require.resolve('./supabase');
require.cache[supabasePath] = {
  exports: {
    supabase: {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: 'owner' }, access_token: 'fixture' } },
        }),
      },
    },
  },
} as NodeModule;
const { discoveryBatch } = require('./discoveryBatch') as typeof import('./discoveryBatch');
const { loadDiscoverCreatorSuggestions, rememberRail, warmRail } =
  require('./discoverCreatorsLoad') as typeof import('./discoverCreatorsLoad');
const store = () =>
  new EngagementStore('owner', { read: async () => false, write: async () => {}, failed: () => {} });
test('batch reads share transport, exclude stale consumers, and reject owner changes and server errors', async (t) => {
  let calls = 0;
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
  });
  global.fetch = async () => {
    calls++;
    return Response.json({ items: [], next: null });
  };
  const a = new AbortController(),
    b = new AbortController();
  const first = discoveryBatch('owner', 'creators', {}, a.signal);
  const second = discoveryBatch('owner', 'creators', {}, b.signal);
  a.abort();
  await assert.rejects(first, /Cancelled/);
  assert.deepEqual(await second, { items: [], next: null });
  await assert.rejects(discoveryBatch('other', 'creators', {}, b.signal), /Session changed/);
  assert.equal(calls, 1);
  global.fetch = async () => Response.json({}, { status: 503 });
  await assert.rejects(discoveryBatch('owner', 'creators', {}, b.signal), /unavailable/);
});
test('rail handoff stays in the same session, seeded cards avoid status reads and block events purge warm data', async (t) => {
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
  });
  global.fetch = async () =>
    Response.json({
      items: [
        {
          creator: { userId: 'c', username: 'alice', followersCount: 10, isFollowing: true },
          previewUrls: [],
        },
      ],
      next: null,
    });
  const follows = store();
  const page = await loadDiscoverCreatorSuggestions({
    follows,
    signal: new AbortController().signal,
    limit: 6,
  });
  assert.equal(follows.snapshot('c').active, true);
  rememberRail(follows, page.items);
  assert.equal(warmRail(follows).length, 1);
  assert.deepEqual(warmRail(store()), []);
  requestFeedReload('visibility');
  assert.deepEqual(warmRail(follows), []);
});
test('old server uses supplied video rows without product or collection reads', async (t) => {
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
  });
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response(null, { status: 404 });
  };
  const page = await loadDiscoverCreatorSuggestions({
    follows: store(),
    signal: new AbortController().signal,
    limit: 6,
    videos: [{ curator_id: '@alice', collection_id: 'col', thumbnail: 'hero' } as never],
    profile: async () => ({ userId: 'c', username: 'alice' }) as never,
  });
  assert.equal(calls, 1);
  assert.deepEqual(page.items[0]?.previewUrls, ['hero']);
});
