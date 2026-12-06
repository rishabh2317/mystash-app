import assert from 'node:assert/strict';
import { test } from 'node:test';
import { savedCardShopping } from './savedCardShopping';

const first = { id: '1', merchant: 'shop.example', url: 'https://shop.example/item/1', qualification: 'Check size' };
const second = { ...first, id: '2', url: 'https://shop.example/item/2' };
const search = 'https://www.google.com/search?q=saved+product';

test('shows all distinct listing URLs even at the same merchant', () => {
  assert.deepEqual(savedCardShopping({ url: first.url, listings: [first, second, first] }),
    { kind: 'sheet', listings: [first, second] });
});
test('one qualified listing opens directly and an empty list opens Google', () => {
  assert.deepEqual(savedCardShopping({ url: search, listings: [first, first] }), { kind: 'direct', url: first.url });
  assert.deepEqual(savedCardShopping({ url: search, listings: [] }), { kind: 'direct', url: search });
  assert.throws(() => savedCardShopping({ url: 'javascript:invalid', listings: [] }));
});
