import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { brotliCompressSync } from 'node:zlib';
import { creatorProductLinks } from './urlCanonicalization';
import { previewProductLink } from './productLinkPreview';
import { withMerchant, Cooling } from './merchantConcurrency';

delete process.env.STUDIO_REDIS_URL;
const ctx = { creatorLink: true, traceId: 't', ingestId: 'i', allowAiFallback: false };
test('creator identity strips tracking but retains variants and exact private destinations', () => {
  const raw = 'https://www.amazon.in/Watch/dp/B0FQG8MSVT/ref=abc?tag=one&color=black&sig=x%2By#sku';
  const links = creatorProductLinks([
    raw,
    raw.replace('one', 'two'),
    raw.replace('black', 'red'),
    'https://user:pass@example.org',
  ]);
  assert.deepEqual(
    [...links.keys()],
    ['https://www.amazon.in/dp/B0FQG8MSVT?color=black', 'https://www.amazon.in/dp/B0FQG8MSVT?color=red'],
  );
  assert.equal([...links.values()][0], raw);
});
test('simultaneous creator requests share a bounded retry and one canonical write', async (t) => {
  const html =
    '<script type="application/ld+json">' +
    JSON.stringify({
      '@type': 'Product',
      name: 'Field Pack',
      image: 'https://shop.example/image.jpg',
      brand: 'Field',
      offers: { '@type': 'Offer', price: '110', priceCurrency: 'INR' },
    }) +
    '</script>';
  let requests = 0;
  t.mock.method(dns, 'lookup', async () => [{ family: 4, address: '93.184.216.34' }]);
  t.mock.method(https, 'get', (_url: URL, _opts: unknown, cb: Function) => {
    const statusCode = ++requests === 1 ? 503 : 200;
    const body = Readable.from([brotliCompressSync(html)]);
    cb(
      Object.assign(body, { statusCode, headers: { 'content-type': 'text/html', 'content-encoding': 'br' } }),
    );
    return new EventEmitter();
  });
  const writes: unknown[] = [];
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
      upsert: async (row: unknown) => {
        writes.push(row);
        return { error: null };
      },
    }),
  };
  const previews = await Promise.all(
    Array.from({ length: 12 }, (_, index) => {
      const [url] = creatorProductLinks(['https://shop.example/item?tag=partner' + index]).keys();
      return previewProductLink(admin as never, url!, { ...ctx, ingestId: String(index) });
    }),
  );
  assert.equal(requests, 2);
  assert.equal(writes.length, 1);
  assert.doesNotMatch(JSON.stringify(writes), /partner/);
  assert.ok(
    previews.every((p) => p.name === 'Field Pack' && p.currency === 'INR' && p.price.includes('110')),
  );
});
test('fresh canonical product can serve a different creator without DNS or HTTP', async (t) => {
  const lookup = t.mock.method(dns, 'lookup', async () => {
    throw Error('unexpected lookup');
  });
  const row = {
    name: 'Brass Lamp',
    price: '99',
    currency: 'INR',
    page_evidence: { name: 'Brass Lamp' },
    extraction_source: 'scrape_currency_v2',
    last_extracted_at: new Date().toISOString(),
  };
  const admin = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }),
  };
  const result = await previewProductLink(admin as never, 'https://shop.example/lamp', ctx);
  assert.equal(result.name, row.name);
  assert.equal(result.priceSource, 'canonical_cache');
  assert.equal(lookup.mock.callCount(), 0);
});
test('per-host capacity is released and cooldown suppresses subsequent requests', async () => {
  const signal = AbortSignal.timeout(3500);
  let active = 0,
    peak = 0;
  await Promise.all(
    Array.from({ length: 6 }, () =>
      withMerchant('queue.example', signal, async () => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
      }),
    ),
  );
  assert.equal(peak, 2);
  await withMerchant('queue.example', signal, async (cool) => cool(429, 10));
  await assert.rejects(
    withMerchant('queue.example', signal, async () => {}),
    Cooling,
  );
});

import { creatorIdentity } from './urlCanonicalization';
import { creatorCorrection, creatorFailure, creatorQuality, canCompleteManually } from './creatorRecovery';
import { productEvidence } from './creatorMerchantFacts';
import { InMemoryCatalogRepository, CatalogService } from '../catalog/factory';

const fixtures = [
  ['www.amazon.in/dp/B0FQG8MSVT', 'B0FQG8MSVT'],
  ['www.flipkart.com/a/p/itm123?pid=FP123', 'FP123'],
  ['www.myntra.com/shoes/item/12345/buy', '12345'],
  ['luxe.ajio.com/watch/p/1234_black', '1234_black'],
  ['www.meesho.com/watch/p/abc123', 'abc123'],
  ['luxury.tatacliq.com/watch/p-mp123', 'mp123'],
  ['www.nykaa.com/foundation/p/98132', '98132'],
  ['casiostore.bhawar.com/collections/watches/products/casio-123', 'casio-123'],
];
for (const [path, sku] of fixtures)
  test('storefront identity and product evidence ' + path, () => {
    const url = new URL('https://' + path);
    assert.equal(creatorIdentity(url.href).id, sku);
    const html =
      '<script id="__NEXT_DATA__">' +
      JSON.stringify({
        props: {
          pageProps: { product: { sku, title: 'Coral field watch', image: 'https://cdn.example/a.jpg' } },
        },
      }) +
      '</script>';
    const card = productEvidence(html, url, {
      extractTitle: () => null,
      extractImage: () => null,
      metaTag: () => null,
    });
    assert.equal(card.name, 'Coral field watch');
    assert.equal(card.image, 'https://cdn.example/a.jpg');
    assert.equal(card.price, null);
    url.searchParams.set('color', 'red');
    assert.notEqual(creatorIdentity(url.href).key, creatorIdentity('https://' + path).key);
  });
test('merchant errors distinguish missing items, retryable requests and unsafe links', async () => {
  assert.equal(creatorFailure('HTTP 429'), 'limited');
  assert.equal(creatorFailure('HTTP 403'), 'blocked');
  assert.equal(creatorFailure('HTTP 404'), 'gone');
  assert.equal(await canCompleteManually('http://127.0.0.1/', 'HTTP 403'), false);
  assert.equal(await canCompleteManually('https://shop.example/', 'HTTP 410'), false);
  assert.deepEqual(creatorCorrection({ name: '  Red watch ', price: '' }), {
    name: 'Red watch',
    price: '—',
    currency: null,
  });
  assert.equal(creatorCorrection({ name: 'Watch', price: 20, currency: 'inr' }).price, 'INR 20');
  for (const price of ['-10', '99x', '0', 'NaN'])
    assert.throws(() => creatorCorrection({ name: 'Watch', price, currency: 'INR' }));
  assert.equal(creatorQuality({ name: 'item', creator_state: 'pending_blocked' }), 0);
});
test('merchant facts are shared while edits are draft scoped and unverified', async () => {
  const service = new CatalogService(new InMemoryCatalogRepository());
  const seed = {
    name: 'Field watch',
    url: 'https://www.myntra.com/shoes/item/12345/buy',
    draftId: 'first',
    source: 'merchant',
  };
  const initial = await service.resolveStudioProduct(seed);
  const second = await service.resolveStudioProduct({
    ...seed,
    draftId: 'second',
    url: seed.url.replace('item', 'watch'),
  });
  assert.equal(initial.id, second.id);
  const correction = await service.resolveStudioProduct({ ...seed, source: 'edited', name: 'My watch' });
  assert.notEqual(correction.id, initial.id);
  assert.equal(correction.verificationStatus, 'UNVERIFIED');
  assert.equal((await service.getById(initial.id))?.name, 'Field watch');
});
test('stale fallback never presents historical prices and a gone listing stays unavailable', async (t) => {
  t.mock.method(dns, 'lookup', async () => [{ family: 4, address: '93.184.216.34' }]);
  t.mock.method(https, 'get', (url: URL, _opts: unknown, cb: Function) => {
    cb(
      Object.assign(Readable.from([]), {
        statusCode: url.hostname === 'gone.example' ? 404 : 403,
        headers: {},
      }),
    );
    return new EventEmitter();
  });
  const row = {
    name: 'Desk lamp',
    price: 'INR 500',
    currency: 'INR',
    page_evidence: { name: 'Desk lamp' },
    extraction_source: 'scrape_currency_v2',
    last_extracted_at: new Date(Date.now() - 2 * 86400000).toISOString(),
  };
  const admin = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: table === 'canonical_products' ? row : null }) }),
      }),
    }),
  };
  const result = await previewProductLink(admin as never, 'https://stale.example/lamp', ctx);
  assert.equal(result.stale, true);
  assert.equal(result.price, '—');
  assert.equal(result.currency, undefined);
  await assert.rejects(previewProductLink(admin as never, 'https://gone.example/lamp', ctx), /404/);
});
import { ProductResolver } from '../product-intelligence/resolver/ProductResolver';
import { getProductIntelligenceConfig } from '../product-intelligence/config';
test('Studio completion without a price reuses PI without paid discovery', async () => {
  const writes: unknown[] = [];
  const resolver = new ProductResolver(
    new CatalogService(new InMemoryCatalogRepository()),
    {
      search: async () => {
        throw Error('unexpected discovery');
      },
    },
    {
      updateResolution: async (row) => {
        writes.push(row);
      },
    },
    { write: async () => {} },
    getProductIntelligenceConfig(),
    null,
    'ingest',
  );
  const [result] = await resolver.resolveIngest([
    {
      name: 'My brass lamp',
      creatorSuppliedUrl: true,
      studioSource: 'edited',
      confidence: 0,
      draftId: 'd1',
      externalId: 'e1',
      merchantUrl: 'https://shop.example/products/lamp',
      price: '—',
    },
  ]);
  assert.equal(result?.resolutionStatus, 'UNVERIFIED');
  assert.ok(result?.catalogProductId);
  assert.equal(writes.length, 1);
});
test('Shopify uses the requested variant image and never assumes a currency or minor unit', () => {
  const page =
    '<script id="ProductJson-main">' +
    JSON.stringify({
      handle: 'field-watch',
      title: 'Watch',
      variants: [
        { id: 1, sku: 'RED', price: 49900 },
        { id: 2, sku: 'BLUE', featured_image: { src: '//cdn.example/blue.jpg' } },
      ],
    }) +
    '</script>';
  const card = productEvidence(page, new URL('https://shop.example/products/field-watch?variant=2'), {
    extractImage: () => null,
    extractTitle: () => null,
    metaTag: () => null,
  });
  assert.equal(card.sku, 'BLUE');
  assert.equal(card.image, 'https://cdn.example/blue.jpg');
  assert.equal(card.price, null);
});
test('short links resolve once and retain their independent draft identity', async (t) => {
  const records = new Map<string, any>();
  const aliases = new Map<string, any>();
  let requests = 0;
  const target = 'https://store.example/products/lamp';
  const raw = 'https://short.example/shop1';
  t.mock.method(dns, 'lookup', async () => [{ family: 4, address: '93.184.216.34' }]);
  t.mock.method(https, 'get', (url: URL, _opts: unknown, cb: Function) => {
    requests++;
    const redirect = url.hostname === 'short.example';
    const body = Readable.from([
      Buffer.from('<script type="application/ld+json">{"@type":"Product","name":"Ceramic lamp"}</script>'),
    ]);
    cb(
      Object.assign(body, {
        statusCode: redirect ? 302 : 200,
        headers: redirect ? { location: target + '?tag=one' } : { 'content-type': 'text/html' },
      }),
    );
    return new EventEmitter();
  });
  const admin = {
    from: (table: string) => ({
      select: () => ({
        eq: (_k: string, key: string) => ({
          maybeSingle: async () => ({ data: (table === 'canonical_products' ? records : aliases).get(key) }),
        }),
      }),
      upsert: async (row: any) => {
        if (table === 'canonical_products') records.set(row.canonical_url, row);
        else row.forEach((r: any) => aliases.set(r.identity, r));
        return { error: null };
      },
    }),
  };
  const first = await previewProductLink(admin as never, raw, ctx);
  assert.equal(first.merchantUrl, target);
  assert.equal(records.size, 1);
  assert.equal(JSON.stringify([...records.values()]).includes('tag='), false);
  const direct = await previewProductLink(admin as never, target, ctx);
  assert.notEqual(first.externalId, direct.externalId);
  assert.equal(direct.name, first.name);
  assert.equal(requests, 2);
});

import { previewManualLinks, manualDraftRow } from '../manualIngest';
test('batch import preserves blocked and limited affiliate destinations, rejects gone URLs and never invents a price', async (t) => {
  t.mock.method(dns, 'lookup', async () => [{ family: 4, address: '93.184.216.34' }]);
  t.mock.method(https, 'get', (url: URL, _opts: unknown, cb: Function) => {
    cb(Object.assign(Readable.from([]), { statusCode: Number(url.pathname.slice(1)), headers: {} }));
    return new EventEmitter();
  });
  const inputs = [
    'https://blocked.example/403?tag=abc#x',
    'https://limited.example/429?tag=a%2Bb',
    'https://removed.example/404',
  ];
  const links = creatorProductLinks(inputs);
  const admin = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  };
  const { okMeta, failedProductUrls } = await previewManualLinks(
    admin as never,
    links,
    [...links.keys()],
    'draft',
    'trace',
    true,
  );
  assert.deepEqual(failedProductUrls, [inputs[2]]);
  const drafts = okMeta.map((item) => manualDraftRow('draft', item));
  assert.deepEqual(
    drafts.map((d) => d.creator_state),
    ['pending_blocked', 'pending_limited'],
  );
  assert.deepEqual(
    drafts.map((d) => d.creator_destination),
    inputs.slice(0, 2),
  );
  assert.ok(
    drafts.every(
      (d) =>
        d.price === '—' &&
        d.affiliate_url === '' &&
        d.resolution_status === 'UNRESOLVED' &&
        !d.merchant_url?.includes('tag='),
    ),
  );
});

test('an existing verified merchant URL retains its catalog identity', async () => {
  const service = new CatalogService(new InMemoryCatalogRepository());
  const url = 'https://official.example/products/verified';
  const verified = await service.createFromResolve({
    canonicalSlug: 'verified-watch',
    name: 'Watch',
    normalizedName: 'watch',
    brand: null,
    model: null,
    category: null,
    merchantUrl: url,
    verificationStatus: 'VERIFIED',
    verificationSource: 'merchant_html',
    verificationVersion: 'v1',
  });
  const resolved = await service.resolveStudioProduct({
    draftId: 'd',
    url,
    source: 'merchant',
    name: 'Watch',
  });
  assert.equal(resolved.id, verified.id);
  const edited = await service.resolveStudioProduct({ draftId: 'd', url, source: 'edited', name: 'Edited' });
  assert.notEqual(edited.id, verified.id);
  assert.equal(edited.merchantUrl, null);
});

test('login widgets do not hide product schema, visible challenges still block extraction', () => {
  const html =
    '<!-- Login recaptcha --><script src="https://www.google.com/recaptcha/enterprise.js"></script><script type="application/ld+json">' +
    JSON.stringify({
      '@type': 'Product',
      name: 'Junghans FORM Watch',
      brand: { name: 'Junghans' },
      offers: {
        '@type': 'Offer',
        price: 54000,
        priceCurrency: 'INR',
        availability: 'https://schema.org/InStock',
      },
    }) +
    '</script>';
  const url = new URL('https://luxury.tatacliq.com/watch/p-mp123456');
  const parsers = { extractImage: () => null, extractTitle: () => null, metaTag: () => null };
  assert.equal(productEvidence(html, url, parsers).price, 'INR 54000');
  assert.equal(productEvidence('<title>Access denied</title>' + html, url, parsers).name, '');
});
test('late product schema supplies SKU and availability, suppresses sold-out price', async (t) => {
  const html =
    '<head><meta property="og:title" content="Pen"></head><body>' +
    ' '.repeat(1000000) +
    '<script type="application/ld+json">' +
    JSON.stringify([
      {
        '@type': 'Product',
        name: 'Fountain pen',
        sku: 'PEN123',
        offers: { price: 550, priceCurrency: 'INR', availability: 'https://schema.org/OutOfStock' },
      },
    ]) +
    '</script></body>';
  t.mock.method(dns, 'lookup', async () => [{ family: 4, address: '93.184.216.34' }]);
  t.mock.method(https, 'get', (_url: URL, _opts: unknown, cb: Function) => {
    cb(
      Object.assign(Readable.from([Buffer.from(html)]), {
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );
    return new EventEmitter();
  });
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
      upsert: async () => ({ error: null }),
    }),
  };
  const links = creatorProductLinks(['https://www.flipkart.com/pen/p/itm123abc']);
  const { okMeta } = await previewManualLinks(
    admin as never,
    links,
    [...links.keys()],
    'draft',
    'trace',
    true,
  );
  assert.equal(okMeta[0]?.state, 'sold_out');
  assert.equal(okMeta[0]?.price, null);
});

test('manual retry only refreshes unfinished or stale product details', async () => {
  const { canRetryCreatorPreview } = await import('./creatorRecovery');
  for (const state of ['edited', 'merchant', 'sold_out']) assert.equal(canRetryCreatorPreview(state), false);
  for (const state of ['pending_blocked','pending_timeout','pending_limited','pending_incomplete','stale'])
    assert.equal(canRetryCreatorPreview(state), true);
});

test('creator tag sync uses publish order, keeps excluded rows last and leaves other flows unchanged', async () => {
  const { orderCreatorTags } = await import('../collection/ingestBridge');
  const rows = ['a','b','c'].map(external_id => ({external_id}));
  assert.deepEqual(orderCreatorTags(rows, ['c','a']).map(row => row.external_id), ['c','a','b']);
  assert.deepEqual(orderCreatorTags(rows).map(row => row.external_id), ['a','b','c']);
});
