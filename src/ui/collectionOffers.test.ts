import assert from 'node:assert/strict';
import { it } from 'node:test';
import { loadCollectionPreviews } from './collectionOffers';

it('bounds simultaneous previews, deduplicates products and publishes independently', async () => {
  let active = 0;
  let peak = 0;
  const ready: string[] = [];
  let resume!: () => void;
  const slow = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await loadCollectionPreviews(
    ['slow', 'b', 'c', 'b', 'd', 'broken'],
    async (id) => {
      peak = Math.max(peak, ++active);
      if (id === 'slow') await slow;
      else await Promise.resolve();
      if (id === 'd') resume();
      active--;
      if (id === 'broken') throw new Error('offline');
      return [];
    },
    (id) => ready.push(id),
    () => false,
  );
  assert.equal(peak, 3);
  assert.notEqual(ready[0], 'slow');
  assert.deepEqual(ready.sort(), ['b', 'c', 'd', 'slow']);
});

it('stops queued work and ignores late results on leaving a collection', async () => {
  let cancelled = false;
  let calls = 0;
  await loadCollectionPreviews(
    ['1', '2', '3', '4'],
    async () => {
      calls++;
      cancelled = true;
      return [];
    },
    () => assert.fail('published a stale preview'),
    () => cancelled,
  );
  assert.equal(calls, 1);
});
