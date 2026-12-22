// Run with node --import tsx scripts/benchmarkPublicStash.ts from backend.
// Compare identical visible rows. Excludes transport headers and image files.
import { gzipSync } from 'node:zlib';
import { packWindow } from '../src/public-stash/window';
import type { StashPage } from '../src/public-stash/contracts';
import { distinctItems } from '../../src/public-stash/window';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const items = Array.from({ length: 10000 }, (_, i) => ({
  id: randomUUID(),
  title: 'Runner ' + i + ' lightweight training shoes',
  namespace: 'catalog' as const,
  brand: 'Brand ' + i,
  image: 'https://images.example.org/products/' + randomUUID() + '.jpg',
}));
const first: StashPage = {
  schemaVersion: 1,
  publicId: randomUUID(),
  tab: 'products',
  curator: { username: 'owner', firstName: 'Owner', avatarUrl: null },
  counts: { products: 10000, places: 0 },
  items: items.slice(0, 20),
  nextCursor: 'cursor',
};
const sizes = (data: unknown) => {
  const body = Buffer.from(JSON.stringify(data));
  return [body.length, gzipSync(body).length];
};
const packet = packWindow(first, []);
console.log('bytes [raw, gzip]', {
  standard: sizes(first),
  cold: sizes(packet),
  resume: sizes(
    packWindow(
      first,
      packet.slices.map((s) => s.tag),
    ),
  ),
});
for (const n of [100, 1000, 10000]) {
  const data = items.slice(0, n);
  const before = () =>
    data.filter(
      (item, index, all) =>
        all.findIndex((other) => other.id === item.id && other.namespace === item.namespace) === index,
    );
  const after = () => distinctItems(data);
  assert.deepEqual(before(), after());
  function median(run: typeof before) {
    const samples = Array.from({ length: 11 }, () => {
      const t = performance.now();
      run();
      return performance.now() - t;
    });
    return samples.sort((a, b) => a - b)[5].toFixed(3);
  }
  console.log(n, 'median ms', median(before), median(after));
}
