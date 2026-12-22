import test from 'node:test';
import assert from 'node:assert/strict';
import { createOfferCache } from './offerCache';
import { hydrateOffers } from './productPageMap';

test('previews and taps share one lookup, expire on schedule and enforce capacity', async () => {
  let time = 0,
    calls = 0;
  const cache = createOfferCache<number>(30, 2, () => time);
  const load = () => cache.load('user:IN', 'a', async () => ++calls, Boolean);
  assert.deepEqual(await Promise.all([load(), load()]), [1, 1]);
  time = 29;
  assert.equal(await load(), 1);
  time = 30;
  assert.equal(await load(), 2);
  cache.put('user:IN', 'b', 1);
  cache.put('user:IN', 'c', 2);
  assert.equal(cache.peek('user:IN', 'a'), undefined);
});

test('no failed, empty or invalidated results survive a retry', async () => {
  const cache = createOfferCache<number>();
  await assert.rejects(
    cache.load(
      'a',
      'x',
      async () => {
        throw Error('offline');
      },
      Boolean,
    ),
  );
  await cache.load('a', 'x', async () => 0, Boolean);
  assert.equal(cache.peek('a', 'x'), undefined);
  const loading = cache.load('a', 'x', async () => 2, Boolean);
  cache.remove('x');
  await loading;
  assert.equal(cache.peek('a', 'x'), undefined);
  assert.equal(await cache.load('a', 'x', async () => 3, Boolean), 3);
});

test('account, region and session switches isolate hits and late responses', async () => {
  for (const scope of ['1:b:IN', '1:a:US', '2:a:IN']) {
    const cache = createOfferCache<number>();
    cache.put('1:a:IN', 'b', 1);
    const prior = cache.load('1:a:IN', 'a', async () => 1, Boolean);
    assert.equal(cache.peek(scope, 'b'), undefined);
    await prior;
    assert.equal(cache.peek(scope, 'a'), undefined);
  }
});

test('projection retains price and variant, discards raw URLs and fails closed on unknown actions', () => {
  const [offer, bad] = hydrateOffers([
    {
      id: 'a',
      merchant: 'Store',
      price: '0',
      currency: 'INR',
      url: 'https://shop.example',
      variant: { status: 'matching', label: 'Black' },
      action: 'buy',
    },
    { id: 'b', action: 'other' },
  ]);
  assert.equal(offer.price, '0');
  assert.equal(offer.currency, 'INR');
  assert.equal(offer.variant?.label, 'Black');
  assert.equal('url' in offer, false);
  assert.equal(bad.action, 'none');
});
