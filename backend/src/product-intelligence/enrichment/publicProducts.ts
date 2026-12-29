import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addResource } from '../../finops/meter';
import { assertImportWorkActive, importProviderFetch } from '../../user-import/workContext';
import { normalizeImage, sniffImage } from '../../user-import/media/imageCodec';
import { publicImageUrl } from '../../public-stash/publicMedia';
import { getBullmqCommandRedis, withTimeout } from '../../workers/redisConnection';
import { admitPublicProductLookup, productRequestTimeout } from '../budget';
import { parseIcecat, parseFood, fold, type ProductKey, type Facts } from './productFacts';

const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const client = 'MyStash-Find/1.0 (https://mystash.in)';
export function productRequest(source: Facts['source'], key: ProductKey, user?: string) {
  if (source === 'openfoodfacts')
    return 'https://world.openfoodfacts.org/api/v2/product/' + key.gtin + '.json?fields=code,brands';
  const query = new URLSearchParams({
    shopname: user!,
    lang: 'EN',
    content: 'generalinfo,featuregroups,image',
  });
  if (key.gtin) query.set('GTIN', key.gtin);
  else {
    query.set('Brand', key.brand);
    query.set('ProductCode', key.mpn!);
  }
  return 'https://live.icecat.biz/api?' + query;
}
export async function readProductResponse(
  url: string,
  headers: Record<string, string>,
  limit: number,
  signal: AbortSignal,
) {
  const res = await importProviderFetch(url, {
    headers: { 'User-Agent': client, ...headers },
    redirect: 'error',
    signal,
  });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel();
    if (res.status === 404) return null;
    throw new Error('public product unavailable');
  }
  const reader = res.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error('oversize product');
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  } finally {
    addResource('find_public_product_bytes', size);
    await reader.cancel();
  }
}

async function mirror(admin: SupabaseClient, image: string, signal: AbortSignal) {
  const bytes = await readProductResponse(image, {}, 3_000_000, signal);
  const mime = bytes && sniffImage(bytes);
  if (!bytes || !mime) return;
  const { thumbnail } = await normalizeImage(bytes, mime);
  signal.throwIfAborted();
  assertImportWorkActive();
  const bucket = admin.storage.from('product-thumbnails');
  const path = 'icecat/' + hash(thumbnail) + '.jpg';
  const { error } = await bucket.upload(path, thumbnail, {
    contentType: 'image/jpeg',
    upsert: false,
    cacheControl: '86400',
  });
  if (error && String((error as { statusCode?: string }).statusCode) !== '409')
    throw new Error('thumbnail upload failed');
  return publicImageUrl(bucket.getPublicUrl(path).data.publicUrl) ?? undefined;
}

export async function publicProduct(
  admin: SupabaseClient,
  key: ProductKey,
  category: string,
  needImage: boolean,
  redis = getBullmqCommandRedis,
): Promise<Facts | null> {
  const food = /\b(food|foods|grocery|groceries|snacks?|beverages?|drinks?)\b/i.test(category);
  const user = process.env.FIND_ICECAT_USERNAME?.trim();
  if (
    food
      ? !key.gtin || process.env.FIND_OPEN_FOOD_FACTS !== 'true'
      : !user || user.toLowerCase() === 'openicecat-live'
  )
    return null;
  const source = food ? 'openfoodfacts' : 'icecat';
  const artwork = !food && needImage && process.env.FIND_ICECAT_LICENSED_IMAGES === 'true';
  const metric = (name: string, n = 1) => addResource('find_' + source + '_' + name, n);
  const start = Date.now();
  try {
    assertImportWorkActive();
    const cache = redis();
    if (cache.status !== 'ready') {
      metric('cache_unavailable');
      return null;
    }
    const prefix = 'find:product:1:' + source;
    const id =
      prefix +
      ':' +
      hash(
        JSON.stringify([
          food ? '' : user,
          fold(key.brand),
          key.gtin?.padStart(14, '0'),
          fold(key.mpn),
          artwork,
          artwork && process.env.SUPABASE_URL,
        ]),
      );
    const cached = await withTimeout(cache.get(id), 150, 'product read');
    assertImportWorkActive();
    if (cached !== null) {
      metric('cache_hit');
      return JSON.parse(cached);
    }
    // One global admission per provider per 1.1s. No waiting or retry queues.
    if (
      !admitPublicProductLookup() ||
      !(await withTimeout(cache.set(prefix + ':gate', '1', 'PX', 1100, 'NX'), 150, 'product gate'))
    ) {
      metric('skipped');
      return null;
    }
    assertImportWorkActive();
    const headers: Record<string, string> = {};
    if (!food && process.env.FIND_ICECAT_API_TOKEN) headers['api-token'] = process.env.FIND_ICECAT_API_TOKEN;
    if (artwork && process.env.FIND_ICECAT_CONTENT_TOKEN)
      headers['content-token'] = process.env.FIND_ICECAT_CONTENT_TOKEN;
    const signal = AbortSignal.timeout(productRequestTimeout(artwork ? 3000 : 1600));
    metric('requests');
    const body = await readProductResponse(productRequest(source, key, user), headers, 850000, signal);
    const raw = body && JSON.parse(body.toString('utf8'));
    const facts = food ? parseFood(raw, key) : parseIcecat(raw, key);
    if (facts) {
      const remote = facts.image;
      delete facts.image;
      if (artwork && remote) {
        try {
          metric('image_requests');
          facts.image = await withTimeout(
            mirror(admin, remote, signal),
            productRequestTimeout(1600),
            'product image',
          );
        } catch {
          assertImportWorkActive();
          metric('image_error');
        }
      }
    }
    metric(facts ? 'matched' : 'miss');
    assertImportWorkActive();
    try {
      await withTimeout(
        cache.set(id, JSON.stringify(facts), 'EX', facts ? (artwork && !facts.image ? 900 : 86400) : 600),
        150,
        'product cache',
      );
    } catch {
      metric('cache_error');
    }
    assertImportWorkActive();
    return facts;
  } catch {
    assertImportWorkActive();
    metric('error');
    return null;
  } finally {
    metric('ms', Date.now() - start);
  }
}
