/** Run from backend with node --env-file=.env --import tsx scripts/benchmarkShoppingOffers.ts.
 * Read-only sample of public collections. No clicks, authenticated sessions or live-price calls.
 */
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { once } from 'node:events';
import express from 'express';
import { createSupabaseAdmin } from '../src/supabase';
import { registerProductPageRoutes } from '../src/product-page/routes';
import { createOfferCache } from '../../src/services/offerCache';

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (q: number) => +sorted[Math.ceil(q * sorted.length) - 1].toFixed(3);
  return {
    n: sorted.length,
    median: quantile(0.5),
    p95: quantile(0.95),
    total: +values.reduce((a, b) => a + b, 0).toFixed(3),
  };
}

async function main() {
  const db = createSupabaseAdmin();
  const published = await db
    .from('collections')
    .select('id')
    .eq('status', 'published')
    .limit(50)
    .throwOnError();
  const tags = await db
    .from('collection_product_tags')
    .select('catalog_product_id')
    .in(
      'collection_id',
      published.data.map((row) => row.id),
    )
    .eq('visibility', 'visible')
    .eq('include_in_publish', true)
    .is('deleted_at', null)
    .not('catalog_product_id', 'is', null)
    .limit(80)
    .throwOnError();
  const ids = [...new Set<string>(tags.data.map((row) => row.catalog_product_id))].slice(0, 10);
  assert(ids.length);
  const app = express();
  registerProductPageRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const measure = async (id: string, compact: boolean) => {
      const url = `http://127.0.0.1:${address.port}/products/${id}/page?country=IN${compact ? '&projection=offers' : ''}`;
      const start = performance.now();
      const res = await fetch(url);
      const text = await res.text();
      const ms = performance.now() - start;
      assert.equal(res.status, 200);
      return {
        ms,
        bytes: Buffer.byteLength(text),
        gzip: gzipSync(text).length,
        offers: JSON.parse(text).offers,
      };
    };
    type Sample = Awaited<ReturnType<typeof measure>>;
    const pages: Sample[] = [],
      small: Sample[] = [],
      hits: number[] = [];
    const cache = createOfferCache<unknown[]>();
    for (let round = 0; round < 2; round++)
      for (const [i, id] of ids.entries()) {
        const first = (i + round) % 2 === 0;
        const a = await measure(id, first),
          b = await measure(id, !first);
        const [page, offers] = first ? [b, a] : [a, b];
        assert.deepEqual(offers.offers, page.offers);
        pages.push(page);
        small.push(offers);
        if (offers.offers.some((o: { action: string }) => o.action !== 'none')) {
          cache.put('guest:IN', id, offers.offers);
          const start = performance.now();
          await cache.load(
            'guest:IN',
            id,
            async () => assert.fail('unexpected request'),
            () => true,
          );
          hits.push(performance.now() - start);
        }
      }
    const report = (rows: typeof pages) => ({
      ms: stats(rows.map((r) => r.ms)),
      bytes: stats(rows.map((r) => r.bytes)),
      gzip: stats(rows.map((r) => r.gzip)),
    });
    console.log(
      JSON.stringify({
        products: ids.length,
        page: report(pages),
        offers: report(small),
        cacheMs: hits.length ? stats(hits) : null,
      }),
    );
  } finally {
    server.close();
  }
}
main().catch((e) => {
  console.error(e.code, e.message?.slice(0, 150));
  process.exitCode = 1;
});
