import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanSpecs, parseFood, parseIcecat, productKey } from './productFacts';
import { publicProduct, readProductResponse } from './publicProducts';
import { enrichVerifiedProduct } from './enrichVerifiedProduct';
import { withFindBudget, withProductBudget } from '../budget';
import { readMerchantPageEvidence } from '../../pipeline/merchantPageEvidence';
import { videoVersion } from '../../stages/findVideoPolicy';
import { publicImageUrl } from '../../public-stash/publicMedia';
import { sameBarcode } from '../search/productIdentityCompatibility';
import type { MerchantEvidence } from '../verification/merchantEvidence';
import type { SupabaseClient } from '@supabase/supabase-js';
import { importWorkContext } from '../../user-import/workContext';
const key = { brand: 'DELL', gtin: '5397184119709', mpn: '5587-9709' };
const raw = {
  data: {
    GeneralInfo: {
      Brand: 'Dell',
      BrandPartCode: key.mpn,
      IcecatId: 56195846,
      GTINs: [{ GTIN: key.gtin, IsApproved: true }],
    },
    FeaturesGroups: [{ Features: [{ Feature: { Name: { Value: 'Memory' } }, PresentationValue: '8 GB' }] }],
    Image: { Pic500x500: 'https://images.icecat.biz/img/gallery_mediums/abc.jpg' },
  },
};
const url = 'https://www.amazon.in/gadget/dp/B000000001';
const evidence = {
  page: { ...key, sku: 'shop1', findSpecs: { Memory: '16 GB' } },
  url,
  pageRead: 'READ',
  usable: true,
  state: 'PAGE_VERIFIED',
  version: 'merchant-evidence-v1',
  reason: 'page_identity_supported',
  origin: 'merchant_page',
} satisfies MerchantEvidence;
const merged = () => ({
  heroImage: null as string | null,
  gallery: [] as string[],
  metadataSources: [] as string[],
  specifications: {} as Record<string, string>,
});
test('provider keys exclude SKUs, invalid checksums and incompatible brand or part', () => {
  assert.equal(productKey({ brand: 'DELL', sku: key.mpn }), null);
  assert.equal(productKey({ ...key, gtin: '5397184119708' }), null);
  assert.ok(sameBarcode('0' + key.gtin, key.gtin));
  assert.equal(sameBarcode('00000000', '00000000'), false);
  assert.equal(parseIcecat(raw, { ...key, mpn: '5587-9710' }), null);
  assert.equal(parseIcecat(raw, { ...key, brand: 'HP' }), null);
  assert.equal(parseIcecat(raw, { ...key, gtin: '3017620422003' }), null);
  assert.equal(parseIcecat({ data: { ...raw.data, DemoAccount: true } }, key), null);
  assert.deepEqual(parseIcecat(raw, key)?.specs, { Memory: '8 GB' });
  assert.equal(
    parseIcecat(
      { data: { ...raw.data, Image: { Pic500x500: raw.data.Image.Pic500x500 + '?token=abc' } } },
      key,
    )?.image,
    undefined,
  );
  const food = {
    status: 1,
    product: { code: '3017620422003', brands: 'Ferrero, Nutella', image_front_url: 'ignored' },
  };
  assert.equal(parseFood(food, key), null);
  assert.deepEqual(parseFood(food, { brand: 'Nutella', gtin: food.product.code }), {
    source: 'openfoodfacts',
    id: food.product.code,
    specs: {},
  });
});
test('only v2 consumer single-product markup supplies bounded new fields', async () => {
  const script =
    '<script type="application/ld+json">' +
    JSON.stringify({
      '@type': 'Product',
      additionalProperty: [{ name: 'Memory', value: '8 GB' }],
      image: 'https://cdn.example.org/i.jpg?token=x',
    }) +
    '</script>';
  const parse = (version: 'v1' | 'v2', consumer: boolean, html = script) =>
    videoVersion.run(version, () =>
      withProductBudget('p', consumer, async () => readMerchantPageEvidence(html, url)),
    );
  assert.equal((await parse('v1', true)).findSpecs, undefined);
  assert.equal((await parse('v2', false)).findSpecs, undefined);
  assert.equal((await parse('v2', true, script + script)).findSpecs, undefined);
  assert.equal((await parse('v2', true)).findImage, undefined);
  assert.deepEqual((await parse('v2', true)).findSpecs, { Memory: '8 GB' });
  assert.deepEqual(
    cleanSpecs([
      ['constructor', 'bad'],
      ['price', '1'],
      ['Storage', '<script>'],
      ['Weight', 20],
    ]),
    { Weight: '20' },
  );
});
test('exact page only, provenance and scoped SKU, stronger fields survive', async () => {
  let calls = 0;
  const lookup = async () => {
    calls++;
    return { ...parseIcecat(raw, key)!, image: undefined, specs: { Memory: '8 GB', Width: '5 cm' } };
  };
  const out = merged();
  for (const variant of ['alternative', 'unconfirmed'] as const)
    assert.equal(
      await enrichVerifiedProduct(
        { ...evidence, variant: { status: variant, label: 'Check colour' } },
        out,
        'tech',
        lookup,
      ),
      null,
    );
  assert.equal(
    await enrichVerifiedProduct({ ...evidence, pageRead: 'UNAVAILABLE' }, out, 'tech', lookup),
    null,
  );
  assert.equal(calls, 0);
  const extra = await enrichVerifiedProduct(evidence, out, 'tech', lookup);
  assert.deepEqual(out.specifications, { Memory: '16 GB', Width: '5 cm' });
  assert.equal(extra?.fields['specifications.Width'].source, 'icecat');
  assert.equal(extra?.facts.sku?.host, 'www.amazon.in');
  assert.equal(calls, 1);
});
test('public cache, provider admission, no artwork hotlink, cancellation and overflow', async (t) => {
  const prev = { ...process.env };
  const fetch = global.fetch;
  t.after(() => {
    global.fetch = fetch;
    process.env = prev;
  });
  process.env.FIND_ICECAT_USERNAME = 'fixture';
  delete process.env.FIND_ICECAT_LICENSED_IMAGES;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return new Response(JSON.stringify(raw));
  };
  const map = new Map<string, string>();
  const redis = () =>
    ({
      status: 'ready',
      get: async (k: string) => map.get(k) ?? null,
      set: async (k: string, v: string) => {
        if (map.has(k)) return null;
        map.set(k, v);
        return 'OK';
      },
    }) as any;
  const run = (part = key) =>
    withFindBudget(() =>
      withProductBudget('fixture', true, () =>
        publicProduct({} as SupabaseClient, part, 'computer', true, redis),
      ),
    );
  const results = await Promise.all([run(), run()]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await run())?.id, '56195846');
  assert.equal((await run())?.image, undefined);
  assert.equal(await run({ ...key, mpn: 'other' }), null);
  assert.equal(calls, 1);
  assert.ok(!JSON.stringify([...map]).includes('images.icecat'));
  await assert.rejects(
    importWorkContext.run({ sourceId: 's', attemptId: 'a', signal: AbortSignal.abort() }, () => run()),
    /abort/i,
  );
  await assert.rejects(readProductResponse(url, {}, 5, AbortSignal.timeout(500)), /oversize/);
});
test('owned thumbnails require exact project, path and digest', (t) => {
  const previous = process.env.SUPABASE_URL;
  t.after(() => {
    if (previous) process.env.SUPABASE_URL = previous;
    else delete process.env.SUPABASE_URL;
  });
  process.env.SUPABASE_URL = 'https://test.supabase.co';
  const path =
    process.env.SUPABASE_URL +
    '/storage/v1/object/public/product-thumbnails/icecat/' +
    'a'.repeat(64) +
    '.jpg';
  assert.equal(publicImageUrl(path), path);
  for (const bad of [
    path + '?token=x',
    path.replace('test.', 'other.'),
    path.replace('icecat', 'private'),
    path.replace('public', 'sign'),
  ])
    assert.equal(publicImageUrl(bad), null);
});

test('licensed Icecat photo goes through the still-image codec and immutable owned storage', async (t) => {
  const prior = { ...process.env },
    fetch = global.fetch;
  t.after(() => {
    global.fetch = fetch;
    process.env = prior;
  });
  Object.assign(process.env, {
    FIND_ICECAT_USERNAME: 'fixture',
    FIND_ICECAT_LICENSED_IMAGES: 'true',
    FIND_ICECAT_CONTENT_TOKEN: 'fixture-token',
    SUPABASE_URL: 'https://test.supabase.co',
  });
  const { execFileSync } = await import('node:child_process');
  const png = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=blue:size=64x64',
    '-frames:v',
    '1',
    '-c:v',
    'png',
    '-f',
    'image2pipe',
    '-',
  ]);
  let uploaded = false;
  global.fetch = async (input, init) => {
    const u = new URL(String(input));
    assert.equal(init?.redirect, 'error');
    const token = new Headers(init?.headers).get('content-token');
    if (u.hostname === 'live.icecat.biz') {
      assert.equal(token, 'fixture-token');
      return new Response(JSON.stringify(raw));
    }
    assert.equal(u.href, raw.data.Image.Pic500x500);
    assert.equal(token, null);
    return new Response(new Uint8Array(png));
  };
  const admin = {
    storage: {
      from: (bucket: string) => ({
        async upload(path: string, bytes: Buffer, options: any) {
          assert.equal(bucket, 'product-thumbnails');
          assert.equal(options.upsert, false);
          assert.equal(bytes.readUInt16BE(0), 0xffd8);
          assert.match(path, /^icecat\/[a-f0-9]{64}\.jpg$/);
          uploaded = true;
          return { error: null };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: process.env.SUPABASE_URL + '/storage/v1/object/public/' + bucket + '/' + path },
        }),
      }),
    },
  } as unknown as SupabaseClient;
  const output = await withFindBudget(() =>
    withProductBudget('fixture', true, () =>
      publicProduct(
        admin,
        key,
        'tech',
        true,
        () => ({ status: 'ready', get: async () => null, set: async () => 'OK' }) as any,
      ),
    ),
  );
  assert.equal(!!uploaded, true);
  assert.match(output?.image ?? '', /^https:\/\/test\.supabase\.co\//);
});
