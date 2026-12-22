import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundedMap, mergeCreators } from './discoveryWindow';
import type { DiscoverCreatorSuggestion } from '../ui/discoverCreators';

test('legacy reads stay bounded, show ordered progress and cancel unfinished work', async () => {
  let count = 0,
    peak = 0;
  const rows = Array.from({ length: 15 }, (_, i) => i);
  const progress: number[][] = [];
  const result = await boundedMap(
    rows,
    new AbortController().signal,
    async (i) => {
      peak = Math.max(++count, peak);
      await new Promise((resolve) => setTimeout(resolve, i % 2 ? 4 : 1));
      count--;
      return i;
    },
    (partial) => progress.push(partial),
  );
  assert.equal(peak, 4);
  assert.deepEqual(result, rows);
  assert.ok(progress.length > 1);
  for (const partial of progress) assert.deepEqual(partial, rows.slice(0, partial.length));
  const request = new AbortController();
  let started = 0;
  await assert.rejects(
    boundedMap(rows, request.signal, async () => {
      started++;
      request.abort();
    }),
    /Cancelled/,
  );
  assert.equal(started, 1);
});

test('warm cards update by creator ID without duplicates on overlapping pages', () => {
  const item = (userId: string, name: string) =>
    ({ creator: { userId, username: name } }) as DiscoverCreatorSuggestion;
  const a = item('1', 'a'),
    b = item('2', 'b'),
    fresh = item('1', 'renamed');
  assert.deepEqual(mergeCreators([a, b], [fresh]), [fresh, b]);
});
