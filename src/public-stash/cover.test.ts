import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverArtOrder, stashCoverImages, stashCountsLabel } from './cover';

const items = [
  null,
  'http://shop.example/bag',
  'https://shop.example/photo?token=private',
  'https://project.supabase.co/storage/v1/object/sign/private/avatar.png',
  'https://shop.example/one',
  'https://shop.example/one',
  'https://shop.example/two',
  'https://shop.example/three',
  'https://shop.example/four',
  'https://shop.example/five',
].map((image, index) => ({ id: String(index), title: 'Product', image }));

test('public cover uses at most four distinct eligible images in published order', () => {
  assert.deepEqual(
    stashCoverImages({ tab: 'products', items }),
    ['one', 'two', 'three', 'four'].map((x) => 'https://shop.example/' + x),
  );
});
test('no private, missing, signed or place media in decorative cover', () => {
  assert.deepEqual(stashCoverImages({ tab: 'products', items: items.slice(0, 4) }), []);
  assert.deepEqual(stashCoverImages({ tab: 'places', items }), []);
  assert.deepEqual(stashCoverImages({ tab: 'products', items: [] }), []);
});
test('counts represent the entire published Stash, independent of pagination', () => {
  assert.equal(stashCountsLabel({ products: 0, places: 1 }), '0 products · 1 place');
  assert.equal(stashCountsLabel({ products: 1, places: 0 }), '1 product · 0 places');
  assert.equal(stashCountsLabel({ products: 33, places: 7 }), '33 products · 7 places');
});

test('fallback art is stable for a link, varies across links and never repeats a tile', () => {
  const pool = Object.freeze(['lake', 'cafe', 'coast', 'balloon', 'palace']);
  const order = coverArtOrder(pool, 'first');
  assert.deepEqual(order, coverArtOrder(pool, 'first'));
  assert.notDeepEqual(order, coverArtOrder(pool, 'second'));
  assert.deepEqual(new Set(order), new Set(pool));
});
