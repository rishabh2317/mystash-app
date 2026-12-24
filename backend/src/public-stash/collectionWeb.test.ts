import { createProductRedirectHandler } from '../shopping/productRedirect';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import type { SupabaseClient } from '@supabase/supabase-js';
import { registerCollectionWeb, projectCollection } from './collectionWeb';
import { escapeHtml } from './web';
import { PublicStashService } from './service';
import { SupabaseCollectionRepository } from '../collection/SupabaseCollectionRepository';
import { UserService } from '../user/UserService';
import { CatalogService } from '../catalog/CatalogService';
import { AtomicEngagementService } from '../engagement/AtomicEngagementService';

const key = (n: number) => '11111111-1111-4111-8111-11111111111' + n;
const id = key(1),
  product = key(2),
  tag = key(3),
  second = key(4);
const item = { id: product, name: 'Camera', price: '₹400', merchant: 'Store', image_url: null };
const base = {
  id: tag,
  collectionId: id,
  tagStatus: 'published',
  visibility: 'visible',
  includeInPublish: true,
  catalogProductId: product,
  merchantUrl: 'secret',
  imageSnapshot: 'https://example.com/image?token=secret',
};
const page = (overrides: Record<string, unknown> = {}) =>
  ({
    collection: {
      id,
      title: '<script> & $&',
      creatorId: key(6),
      originPlatform: 'collection',
      status: 'published',
      visibility: 'public',
      moderationState: 'clear',
      ...overrides,
    },
    media: [],
    tags: [
      base,
      { ...base, id: second, includeInPublish: false },
      { ...base, id: key(5), deletedAt: 'yesterday' },
      { ...base, id: key(7), visibility: 'hidden' },
      { ...base, id: key(8), collectionId: second },
    ],
  }) as unknown as Parameters<typeof projectCollection>[0];

test('share projection excludes hidden, deleted, unrelated and excluded tags and private data', () => {
  const result = projectCollection(page(), [item]);
  assert.deepEqual(
    result.products.map((p) => p.tagId),
    [tag],
  );
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  assert.deepEqual(projectCollection(page(), []).products, []);
});

test('public collection unfurls, aliases, lifetime and creator-scoped outbound links', async (t) => {
  for (const [key, value] of Object.entries({
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture',
    PUBLIC_COLLECTIONS_ENABLED: 'true',
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  let current = page(),
    active = true,
    available = true;
  const clicks: string[] = [];
  t.mock.method(SupabaseCollectionRepository.prototype, 'getAggregate', async () => current);
  t.mock.method(SupabaseCollectionRepository.prototype, 'listPublishedPublicByCreator', async () => []);
  t.mock.method(UserService.prototype, 'getCreatorSnapshot', async () =>
    active ? { creatorUsername: 'alice' } : null,
  );
  t.mock.method(UserService.prototype, 'resolveUsernameRedirect', async (name: string) =>
    name === 'previous' ? 'alice' : null,
  );
  t.mock.method(CatalogService.prototype, 'resolveActiveProduct', async () => item);
  t.mock.method(
    AtomicEngagementService.prototype,
    'recordMerchantClicked',
    async (e: { collectionProductTagId: string }) => clicks.push(e.collectionProductTagId),
  );
  const db = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      return {
        select() {
          return this;
        },
        is() {
          return this;
        },
        eq(field: string, value: unknown) {
          filters[field] = value;
          return this;
        },
        in() {
          return this;
        },
        neq() {
          return { data: [item] };
        },
        limit() {
          return { data: [{}] };
        },
        maybeSingle() {
          if (table === 'video_products')
            return {
              data:
                filters.id === key(8) &&
                filters.video_id === key(7) &&
                filters['videos.collection_id'] === id &&
                filters.catalog_product_id === product
                  ? { sort_order: 1 }
                  : null,
            };
          if (table === 'collection_product_tags')
            return {
              data:
                filters.sort_order === 1 &&
                filters.collection_id === id &&
                filters.catalog_product_id === product
                  ? { id: tag }
                  : null,
            };
          if (table === 'videos') return { data: { id: key(7), collection_id: id } };
          assert.equal(table, 'collections');
          return {
            data: {
              creator_id: current.collection.creatorId,
              status: 'published',
              visibility: 'public',
              moderation_state: 'clear',
            },
          };
        },
      };
    },
    rpc(name: string, args: Record<string, string>) {
      if (name === 'analytics_record_legacy_click') return {};
      assert.equal(name, 'creator_product_destination');
      assert.equal(args.p_collection, current.collection.id);
      assert.equal(args.p_product, product);
      assert.equal(args.p_tag, current.tags[0]!.id);
      return {
        eq(k: string, v: string) {
          assert.equal(k, 'tag_id');
          assert.equal(v, args.p_tag);
          return this;
        },
        maybeSingle() {
          return {
            data: available
              ? { destination: 'https://shop.example/?tag=' + args.p_tag + '&x=%2B', tag_id: args.p_tag }
              : null,
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  const app = express();
  registerCollectionWeb(app, db, new PublicStashService(db), '<head></head><body></body>', escapeHtml);
  app.get('/products/:id/redirect', createProductRedirectHandler(db));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const get = (path: string, method = 'GET') =>
    fetch('http://127.0.0.1:' + addr.port + path, { method, redirect: 'manual' });
  const path = '/collection/' + id;
  const api = '/public-collections/' + id;
  const buy = (collection = id, selected = tag) =>
    get(
      '/public-collections/' +
        collection +
        '/products/' +
        selected +
        '/outbound?format=json&offerId=spoof&collectionId=' +
        second,
      'POST',
    );
  const meta = await get(path);
  assert.match(meta.headers.get('cache-control')!, /no-store/);
  const html = await meta.text();
  assert.match(html, /&lt;script&gt; &amp; \$&amp;/);
  assert.doesNotMatch(html, /secret|shop.example/);
  assert.equal((await get('/@previous' + path)).headers.get('location'), path);
  assert.equal((await get('/@other' + path)).status, 404);
  assert.equal((await get(api)).status, 200);
  assert.equal((await buy(id, second)).status, 404);
  assert.equal((await (await buy()).json()).url, 'https://shop.example/?tag=' + tag + '&x=%2B');
  const watch =
    '/products/' +
    product +
    '/redirect?format=json&creatorOffer=1&collectionId=' +
    id +
    '&videoId=' +
    key(7) +
    '&videoProductId=';
  assert.equal((await get(watch + second)).status, 404);
  assert.equal((await get(watch + key(8) + '&tagId=' + second)).status, 404);
  assert.equal((await (await get(watch + key(8))).json()).url, 'https://shop.example/?tag=' + tag + '&x=%2B');
  available = false;
  assert.equal((await buy()).status, 404);
  available = true;
  for (const blocked of [
    { status: 'draft' },
    { moderationState: 'pending' },
    { visibility: 'unlisted' },
    { visibility: 'private' },
    { deletedAt: 'today' },
  ]) {
    current = page(blocked);
    for (const response of await Promise.all([get(path), get(api), buy()]))
      assert.equal(response.status, 404);
  }
  current = page({ id: second, creatorId: key(9) });
  current.tags = [{ ...current.tags[0]!, id: key(8), collectionId: second }];
  assert.equal(
    (await (await buy(second, key(8))).json()).url,
    'https://shop.example/?tag=' + key(8) + '&x=%2B',
  );
  active = false;
  assert.equal((await get('/collection/' + second)).status, 404);
  assert.deepEqual(clicks, [tag, tag, key(8)]);
});

test('public video uses a canonical supported link and strips unrelated parameters', () => {
  const source = page();
  source.media = [
    { isPrimary: true, canonicalUrl: 'https://youtu.be/abc12345678?tracking=secret' },
  ] as typeof source.media;
  assert.equal(projectCollection(source, [item]).video, 'https://www.youtube.com/watch?v=abc12345678');
  source.media[0]!.canonicalUrl = 'https://example.org/unsupported';
  assert.equal(projectCollection(source, [item]).video, null);
});
