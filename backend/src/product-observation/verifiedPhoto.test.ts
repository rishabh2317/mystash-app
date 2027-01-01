import { FindQueryService } from '../user-import/find/queryService';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { merchantPhoto, verifiedOfferPhotos } from './verifiedPhoto';
import { withProductBudget } from '../product-intelligence/budget';
import { sourceVideoVersion, videoVersion } from '../stages/findVideoPolicy';
import { readMerchantPageEvidence } from '../pipeline/merchantPageEvidence';
import { privateImageContext } from '../user-import/media/privacy';
import { prioritizeMerchantReads } from '../content-source/processing/ContentSourceResolutionService';

const photo = 'https://images.example.org/watch.jpg?v=120&width=480';
const url = 'https://shop.example.org/products/watch';
const action = {
  id: 'a',
  merchant: 'Shop',
  url,
  verifiedExact: true,
  expiresAt: '2099-01-01T00:00:00Z',
  evidence: {
    state: 'PAGE_VERIFIED',
    usable: true,
    pageRead: 'READ',
    url,
    page: { verifiedPagePhoto: photo },
  },
};
const card = { id: 'one', imageUrl: null, listingActions: [{ id: 'a', country: 'IN', verifiedExact: true }] };
function fake(actions: unknown[]) {
  const q = {
    from: () => q,
    select: () => q,
    eq: () => q,
    in: () => q,
    abortSignal: async () => ({
      data: [
        { product_id: 'foreign', actions: [action] },
        { product_id: 'one', actions },
      ],
    }),
  };
  return q as unknown as SupabaseClient;
}
test('late verified offers can fill owner-visible Find and saved cards only', async () => {
  const db = fake([action]);
  assert.deepEqual([...(await verifiedOfferPhotos(db, [card], 'IN'))], [['one', photo]]);
  assert.deepEqual(
    [...(await verifiedOfferPhotos(db, [{ id: 'one', imageUrl: null, merchantProviders: ['Shop'] }], 'IN'))],
    [['one', photo]],
  );
  assert.equal((await verifiedOfferPhotos(db, [card], 'US')).size, 0);
  assert.equal((await verifiedOfferPhotos(db, [{ ...card, imageUrl: 'existing' }], 'IN')).size, 0);
  for (const change of [
    { verifiedExact: false },
    { id: 'x' },
    { expiresAt: '2020-01-01' },
    { expiresAt: 'invalid' },
    ...[
      { state: 'DISCOVERY_VERIFIED' },
      { usable: false },
      { url: url + '/different' },
      { variant: { status: 'alternative' } },
      { pageRead: 'UNAVAILABLE' },
      { page: { verifiedPagePhoto: photo + '&token=x' } },
    ].map((v) => ({ evidence: { ...action.evidence, ...v } })),
  ]) {
    assert.equal((await verifiedOfferPhotos(fake([{ ...action, ...change }]), [card], 'IN')).size, 0);
  }
});
test('photo recovery refuses signed, private and placeholder URLs and tries subsequent same-product assets', async () => {
  for (const uri of [
    photo + '&token=x',
    photo + '#secret',
    'https://localhost/image.jpg',
    'https://x.org/storage/v1/object/sign/a',
    'https://shop.example.org/logo.png',
    'https://shop.example.org/placeholder.png',
    'https://x.org/image?signed=yes',
  ])
    assert.equal(merchantPhoto(uri), null);
  const html =
    '<script type="application/ld+json">' +
    JSON.stringify({
      '@type': 'Product',
      name: 'Watch',
      image: [photo + '&token=x', { contentUrl: photo }],
    }) +
    '</script>';
  const parse = (v: 'v1' | 'v2', consumer: boolean, privateImage = false, page = html) =>
    videoVersion.run(v, () =>
      privateImageContext.run(privateImage, () =>
        withProductBudget('test', consumer, async () => readMerchantPageEvidence(page, url)),
      ),
    );
  assert.equal((await parse('v2', true)).findImage, photo);
  assert.equal((await parse('v2', true, true)).findImage, undefined);
  assert.equal((await parse('v2', false)).findImage, undefined);
  assert.equal((await parse('v1', true)).findImage, undefined);
  assert.equal((await parse('v2', true, false, html + html)).findImage, undefined);
});
test('distinct missing photos get first reads at equal confidence without dropping variants', () => {
  const rows = ['A1', 'A1', 'B2', 'C3'].map((model, i) => ({
    model,
    brand: 'Example',
    merchantUrl: null,
    image: i === 2 ? photo : null,
    evidence: {},
    i,
  }));
  assert.deepEqual(
    prioritizeMerchantReads(rows).map((r) => r.i),
    [0, 3, 1, 2],
  );
  assert.deepEqual(
    rows.map((r) => r.i),
    [0, 1, 2, 3],
  );
});

test('initial and retry processing respect explicit Pixel choices only in both mode', () => {
  const original = process.env.FIND_VIDEO_VERSION;
  try {
    process.env.FIND_VIDEO_VERSION = 'both';
    for (const findVersion of ['v1', 'v2'] as const)
      assert.equal(sourceVideoVersion({ id: 'video', findVersion }), findVersion);
    process.env.FIND_VIDEO_VERSION = 'v1';
    assert.equal(sourceVideoVersion({ id: 'video', findVersion: 'v2' }), 'v1');
  } finally {
    if (original === undefined) delete process.env.FIND_VIDEO_VERSION;
    else process.env.FIND_VIDEO_VERSION = original;
  }
});
test('photo database outages preserve the finding', async () => {
  const db = {
    from: () => {
      throw Error('unavailable');
    },
  } as unknown as SupabaseClient;
  assert.equal((await verifiedOfferPhotos(db, [card], 'IN')).size, 0);
});

test('an authorized Stash page recovers a late verified action in the selected market only', async () => {
  const db = Object.assign(fake([action]), {
    rpc: () => ({
      abortSignal: async () => ({
        data: [
          {
            id: 'one',
            title: 'Watch',
            imageUrl: null,
            marketProviders: [{ country: 'IN', merchant: 'Shop' }],
          },
        ],
      }),
    }),
  });
  const service = new FindQueryService(db);
  const [local] = await service.privateFindingPage('owner', ['one'], async () => 'IN');
  assert.equal(local.imageUrl, photo);
  const [other] = await service.privateFindingPage('owner', ['one'], async () => 'US');
  assert.equal(other.imageUrl, null);
  assert.deepEqual(other.merchantProviders, []);
});
test('only an identical page title and safe asset can repair an older verified action', async () => {
  for (const [sourceTitle, image, expected] of [
    ['Watch', photo, 1],
    ['Other', photo, 0],
    ['Watch', photo + '&token=x', 0],
  ]) {
    const old = { ...action, evidence: { ...action.evidence, page: { title: 'Watch' } } };
    const q = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      in: () => q,
      abortSignal: async () => ({ data: [{ canonical_url: url, image, sourceTitle }] }),
    };
    const db = {
      from: (table: string) => (table === 'canonical_products' ? q : fake([old]).from(table)),
    } as unknown as SupabaseClient;
    assert.equal((await verifiedOfferPhotos(db, [card], 'IN')).size, expected);
  }
});
