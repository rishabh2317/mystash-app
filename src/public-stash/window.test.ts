import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packWindow, validators } from '../../backend/src/public-stash/window';
import type { StashPage } from '../../backend/src/public-stash/contracts';
import { readWindow, distinctItems, retainOnFailure, type Snapshot } from './window';
import { sharedReads } from '../services/sharedReads';

function page(n: number): StashPage {
  return {
    schemaVersion: 1,
    tab: 'products',
    publicId: 'stash',
    curator: { username: 'owner', avatarUrl: null },
    counts: { products: n, places: 0 },
    nextCursor: null,
    items: Array.from({ length: n }, (_, i) => ({
      id: String(i),
      title: 'Product ' + i,
      namespace: 'catalog',
      image: 'https://example.org/product/' + i + '.jpg',
    })),
  };
}

test('unchanged slices require authorized server confirmation, mutations replace stale rows, revocation fails closed', async () => {
  const data = page(40);
  let calls = 0;
  const read = async (path: string) => {
    calls++;
    const params = new URL(path, 'https://example.org').searchParams;
    const tags = validators(params.get('known') ?? undefined);
    const offset = Number(params.get('cursor'));
    const end = offset + Math.max(1, tags.length) * 20;
    return packWindow(
      {
        ...data,
        items: data.items.slice(offset, end),
        nextCursor: end < data.items.length ? String(end) : null,
      },
      tags,
    );
  };
  const first = await readWindow(read, 'stash', 'products', false, true);
  const full = await readWindow(read, 'stash', 'products', false, true, first, '20');
  const resumed = await readWindow(read, 'stash', 'products', false, true, full);
  assert.equal(calls, 3);
  assert.equal(resumed.slices[1].items, full.slices[1].items);
  data.items.splice(25, 1);
  const fresh = await readWindow(read, 'stash', 'products', false, true, resumed);
  assert.equal(fresh.page.items.length, 39);
  assert.ok(!fresh.page.items.some((item) => item.id === '25'));
  await assert.rejects(
    readWindow(
      async () => {
        throw Error('private');
      },
      'stash',
      'products',
      false,
      true,
      fresh,
    ),
    /private/,
  );
  await assert.rejects(
    readWindow(
      async () => ({ ...packWindow(data, []), slices: [{ tag: 'bad' }] }),
      'stash',
      'products',
      false,
      true,
      fresh,
    ),
    /Unmatched/,
  );
});

test('older servers restore page depth and duplicate identities are scoped by namespace', async () => {
  const data = page(40);
  const old = async (path: string) =>
    path.includes('cursor=20')
      ? { ...data, items: data.items.slice(20) }
      : { ...data, items: data.items.slice(0, 20), nextCursor: '20' };
  const one = await readWindow(old, 'stash', 'products', true, false);
  const two = await readWindow(old, 'stash', 'products', true, false, one, '20');
  assert.deepEqual((await readWindow(old, 'stash', 'products', true, false, two)).page, data);
  assert.equal(
    distinctItems([...data.items, ...data.items, { ...data.items[0], namespace: 'discovered' }]).length,
    41,
  );
  await assert.rejects(readWindow(old, 'other', 'products', true, false), /Unexpected/);
  assert.throws(() => validators('x'.repeat(500)));
});

test('deep resume is bounded and follows fresh cursors', async () => {
  const data = page(221);
  const snapshot: Snapshot = {
    page: data,
    slices: packWindow(data, []).slices.map((row) => ({ tag: row.tag, items: row.items! })),
  };
  let requests = 0;
  const result = await readWindow(
    async (path) => {
      requests++;
      const query = new URL(path, 'https://test.invalid').searchParams;
      const tags = validators(query.get('known'));
      const start = Number(query.get('cursor'));
      return packWindow(
        {
          ...data,
          items: data.items.slice(start, start + tags.length * 20),
          nextCursor: start ? null : '200',
        },
        tags,
      );
    },
    'stash',
    'products',
    false,
    true,
    snapshot,
  );
  assert.equal(requests, 2);
  assert.deepEqual(result.page, data);
});

test('transient pagination errors retain rows but session and access errors clear them', () => {
  for (const status of [401, 403, 404, 409]) assert.equal(retainOnFailure('next', status), false);
  for (const status of [undefined, 408, 429, 503]) assert.equal(retainOnFailure('next', status), true);
  assert.equal(retainOnFailure(undefined, 503), false);
});

test('coalesces concurrent reads only and aborts superseded requests', async () => {
  const reads = sharedReads(1000);
  const a = new AbortController(),
    b = new AbortController();
  let calls = 0;
  const request = async () => ++calls;
  const one = reads.run('viewer', a.signal, request),
    two = reads.run('viewer', b.signal, request);
  a.abort();
  await assert.rejects(one, /Cancelled/);
  assert.equal(await two, 1);
  assert.equal(await reads.run('viewer', b.signal, request), 2);
  const pending = reads.run(
    'other',
    b.signal,
    (signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(Error('aborted')))),
  );
  b.abort();
  await assert.rejects(pending, /aborted/);
});
