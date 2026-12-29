import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStage3Timestamps } from '../media/FrameExtractor';
import { cloudSamples } from '../media/CompositeMediaUnderstanding';
import { videoVersion } from './findVideoPolicy';
import {
  withFindBudget,
  withProductBudget,
  remainingProductRequests,
  shareMerchantRead,
} from '../product-intelligence/budget';
import { SerperSearchProvider } from '../product-intelligence/search/SerperSearchProvider';
import { prioritizeMerchantReads } from '../content-source/processing/ContentSourceResolutionService';
import { assertVideoSchema } from '../user-import/find/schema';
import type { SupabaseClient } from '@supabase/supabase-js';

const frames = [1000, 3000, 5000, 7000].map((timestampMs, index) => ({
  timestampMs,
  index,
  storagePath: '',
}));
test('targeted revisit retains the frame ceiling, spacing and timeline spread', () => {
  const more = planStage3Timestamps(
    15000,
    frames,
    8,
    [1010, 14000],
    [1050, 8100, 8101, 9150, 9750, Infinity],
  );
  assert.equal(more.length, 4);
  assert.ok([8100, 9150, 14000].every((t) => more.includes(t)));
  assert.equal(planStage3Timestamps(15000, frames, 4, [], [12000]).length, 0);
  assert.deepEqual(cloudSamples(frames, 1, [4900]), [frames[2]]);
  assert.deepEqual(cloudSamples([...frames, frames[2]], 2, [5050], new Set([5000])).length, 2);
  assert.deepEqual(cloudSamples(frames, 0, [5000]), []);
});
test('high evidence receives the first scarce slots, ties are stable and source order is immutable', () => {
  const input = ['first', 'second', 'third'].map((name, i) => ({
    brand: 'brand',
    name,
    model: i ? 'X1' : null,
    evidence: {},
    merchantUrl: null,
  }));
  assert.deepEqual(
    prioritizeMerchantReads(input).map((x) => x.name),
    ['second', 'third', 'first'],
  );
  assert.equal(input[0].name, 'first');
});
function run<T>(fn: () => Promise<T>) {
  return videoVersion.run('v2', () => withFindBudget(() => withProductBudget('id', true, fn)));
}
test('coalesced merchant reads are isolated, failures retriable and caches scoped to this Find', async () => {
  let count = 0;
  const instance = {};
  const load = () =>
    shareMerchantRead(
      instance,
      'pages',
      'same',
      async () => ({ n: ++count }),
      (value) => value.n !== 1,
    );
  await run(async () => {
    assert.equal((await load()).n, 1);
    const [a, b] = await Promise.all([load(), load()]);
    a.n = 5;
    assert.equal(b.n, 2);
    assert.equal((await load()).n, 2);
  });
  assert.equal((await run(load)).n, 3);
  await videoVersion.run('v1', () =>
    withFindBudget(() =>
      withProductBudget('other', true, async () => {
        await load();
        await load();
      }),
    ),
  );
  assert.equal(count, 5);
});
test('Serper keeps cached results after throttling, stops further paid requests only within the job', async () => {
  let requests = 0;
  const provider = new SerperSearchProvider(
    'test',
    { get: async (q) => (q === 'cached' ? [] : null), set: async () => {} },
    10,
    5,
    async () => {
      requests++;
      return new Response('', { status: 429 });
    },
  );
  await run(async () => {
    assert.equal((await provider.search('A')).kind, 'Failed');
    assert.equal((await provider.search('B')).kind, 'Failed');
    assert.equal((await provider.search('cached')).kind, 'Succeeded');
    assert.equal(remainingProductRequests('searches'), 2);
  });
  assert.equal(requests, 1);
  await run(() => provider.search('A'));
  assert.equal(requests, 2);
});
test('a failed optional cache does not drop verified-search candidates or repeat a successful request', async () => {
  let requests = 0;
  const unavailable = async () => {
    throw Error('cache offline');
  };
  const provider = new SerperSearchProvider(
    'test',
    { get: unavailable, set: unavailable },
    10,
    5,
    async () => {
      requests++;
      return Response.json({ organic: [{ title: 'Example', link: 'https://www.amazon.in/dp/B000000003' }] });
    },
  );
  await run(async () => {
    const result = await provider.search('label');
    assert.equal(result.kind, 'Succeeded');
    assert.equal(result.candidates.length, 1);
    await provider.search('label');
    assert.equal(requests, 1);
  });
});
test('Find v2 fails closed for missing coverage column even if the metering RPC succeeds', async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.FIND_VIDEO_VERSION = 'both';
  process.env.FINOPS_METERING_ENABLED = 'true';
  const db = {
    rpc: () => ({ abortSignal: async () => ({ error: null }) }),
    from: () => ({ select: () => ({ limit: () => ({ abortSignal: async () => ({ error: 'missing' }) }) }) }),
  } as unknown as SupabaseClient;
  await assert.rejects(assertVideoSchema(db), /coverage migration/);
  process.env.FIND_VIDEO_VERSION = 'v1';
  await assertVideoSchema(db);
});
