import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CatalogService } from '../catalog/CatalogService';
import { InMemoryCatalogRepository } from '../catalog/InMemoryCatalogRepository';
import { ContentSourceService } from '../content-source/ContentSourceService';
import { InMemoryContentSourceRepository } from '../content-source/InMemoryContentSourceRepository';
import { DiscoveredProductService } from '../discovered/DiscoveredProductService';
import { InMemoryDiscoveredProductRepository } from '../discovered/InMemoryDiscoveredProductRepository';
import type { CatalogProduct } from '../product-intelligence/domain/types';
import { ProductPageService, ProductPageServiceError } from './ProductPageService';
import { emptyRelatedMediaPort } from './relatedMedia';
import type { ProductPageRelatedMedia } from './domain/types';

const CATALOG_ID = '550e8400-e29b-41d4-a716-446655440001';
const DISCOVERED_ID = '660e8400-e29b-41d4-a716-446655440001';

function baseProduct(
  partial: Partial<CatalogProduct> & Pick<CatalogProduct, 'id' | 'name' | 'status'>,
): CatalogProduct {
  return {
    canonicalSlug: `slug-${partial.id.slice(0, 8)}`,
    brand: 'Sony',
    normalizedName: partial.name.toLowerCase(),
    model: null,
    category: 'Audio',
    description: 'Noise-cancelling headphones.',
    imageUrl: 'https://cdn.example/headphones.jpg',
    merchant: 'Sony Store',
    merchantUrl: 'https://shop.example/headphones',
    preferredShoppingUrl: null,
    affiliateUrl: null,
    shoppingProvider: null,
    currency: 'USD',
    price: '299.00',
    verificationStatus: 'VERIFIED',
    verificationProvider: null,
    verificationSource: null,
    verificationVersion: null,
    lastVerifiedAt: '2026-09-01T00:00:00.000Z',
    aiConfidence: 0.9,
    matchConfidence: 0.8,
    verificationConfidence: 0.95,
    mergedIntoId: null,
    metadata: {
      specifications: { Driver: '30mm' },
      metadataCompleteness: 0.88,
    },
    ...partial,
  };
}

function createHarness(related: ProductPageRelatedMedia[] = []) {
  const catalogRepo = new InMemoryCatalogRepository();
  catalogRepo.seed(
    baseProduct({
      id: CATALOG_ID,
      name: 'WH-1000XM5',
      status: 'ACTIVE',
    }),
  );
  const catalog = new CatalogService(catalogRepo);

  const discoveredRepo = new InMemoryDiscoveredProductRepository();
  discoveredRepo.seed({
    id: DISCOVERED_ID,
    identityKey: 'n_importedmug0001',
    name: 'Ceramic mug',
    brand: 'Acme',
    model: null,
    category: 'Home',
    imageUrl: 'https://cdn.example/mug.jpg',
    price: '12.00',
    currency: 'USD',
    merchant: 'Acme Shop',
    merchantUrl: 'https://shop.example/mug',
    metadata: {},
    matchConfidence: 0.2,
    completeness: 0.3,
    processorVersion: 'test',
  });

  const sourceRepo = new InMemoryContentSourceRepository();
  const sources = new ContentSourceService(sourceRepo, {
    enqueue: async () => 'job',
  });

  const service = new ProductPageService(
    { resolveActiveProduct: (id) => catalog.resolveActiveProduct(id) },
    { getById: (id) => new DiscoveredProductService(discoveredRepo).getById(id) },
    {
      getById: (id) => sources.getById(id),
      listBoundSourceIds: (bind) => sourceRepo.listBoundSourceIds(bind),
    },
    {
      canShopCatalog: (product) => Boolean(product.merchantUrl || product.preferredShoppingUrl),
    },
    {
      listForCatalogProduct: async () => related,
      listMatchingUrls: async (urls) => {
        const wanted = new Set(urls);
        return related.filter((item) => wanted.has(item.url));
      },
    },
  );

  return { service, catalogRepo, discoveredRepo, sourceRepo };
}

async function bindSource(
  sourceRepo: InMemoryContentSourceRepository,
  input: {
    platform: 'youtube' | 'instagram' | 'web';
    externalId: string;
    canonicalUrl: string;
    catalogProductId?: string | null;
    discoveredProductId?: string | null;
  },
) {
  const created = await sourceRepo.insert({
    platform: input.platform,
    externalId: input.externalId,
    canonicalUrl: input.canonicalUrl,
    mediaKind: input.platform === 'web' ? 'WEB_PAGE' : 'VIDEO',
    processingStatus: 'READY',
    pipelineVersion: 'test',
  });
  await sourceRepo.replaceProducts(created.id, [
    {
      contentSourceId: created.id,
      position: 0,
      externalId: 'p1',
      name: 'Item',
      brand: null,
      model: null,
      category: null,
      price: null,
      currency: null,
      image: null,
      merchantUrl: null,
      confidence: null,
      extractionMethod: 'ai_extract',
      sources: [],
      evidence: {},
      processorVersion: 'test',
      catalogProductId: input.catalogProductId ?? null,
      discoveredProductId: input.discoveredProductId ?? null,
    },
  ]);
  return created;
}

describe('ProductPageService', () => {
  it('projects a canonical product without verification internals', async () => {
    const { service, catalogRepo } = createHarness();
    const before = catalogRepo.all().length;
    const page = await service.getPage(CATALOG_ID);
    assert.equal(page.productId, CATALOG_ID);
    assert.equal(page.shoppingProductId, CATALOG_ID);
    assert.equal(page.title, 'WH-1000XM5');
    assert.equal(page.brand, 'Sony');
    assert.equal(page.price, '299.00');
    assert.equal(page.canShop, true);
    assert.equal(page.offers[0]?.action, 'buy');
    assert.equal(page.specifications.Driver, '30mm');
    assert.equal(page.compareAvailable, false);
    assert.equal(page.detailsUpdating, false);
    const json = JSON.stringify(page);
    assert.equal(/verif|confidence|completeness|discovered|catalog[_ ]product|unverified|enrichmentStatus/i.test(json), false);
    if (typeof before === 'number') assert.equal(catalogRepo.all().length, before);
  });

  it('projects a discovered product with merchant listing and no catalogue id', async () => {
    const { service } = createHarness();
    const page = await service.getPage(DISCOVERED_ID);
    assert.equal(page.productId, DISCOVERED_ID);
    assert.equal(page.shoppingProductId, null);
    assert.equal(page.title, 'Ceramic mug');
    assert.equal(page.merchant, 'Acme Shop');
    assert.equal(page.offers[0]?.action, 'listing');
    assert.equal(page.canShop, true);
    assert.equal(page.relatedMedia.length, 0);
    assert.equal(page.compareAvailable, false);
    assert.equal(page.detailsUpdating, false);
    const json = JSON.stringify(page);
    assert.equal(/confidence|completeness|discovered product|unverified|enrichmentStatus/i.test(json), false);
  });

  it('sets detailsUpdating true only while discovered enrichmentStatus is pending', async () => {
    const catalogRepo = new InMemoryCatalogRepository();
    const discoveredRepo = new InMemoryDiscoveredProductRepository();
    discoveredRepo.seed({
      id: DISCOVERED_ID,
      identityKey: 'n_pendingmug0001',
      name: 'Ceramic mug',
      brand: 'Acme',
      model: null,
      category: 'Home',
      imageUrl: null,
      price: null,
      currency: null,
      merchant: null,
      merchantUrl: null,
      metadata: { enrichmentStatus: 'pending' },
      matchConfidence: null,
      completeness: null,
      processorVersion: 'test',
    });
    const catalog = new CatalogService(catalogRepo);
    const discovered = new DiscoveredProductService(discoveredRepo);
    const service = new ProductPageService(
      { resolveActiveProduct: (id) => catalog.resolveActiveProduct(id) },
      { getById: (id) => discovered.getById(id) },
      {
        getById: async () => null,
        listBoundSourceIds: async () => [],
      },
      { canShopCatalog: () => false },
      emptyRelatedMediaPort,
    );

    const pendingPage = await service.getPage(DISCOVERED_ID);
    assert.equal(pendingPage.detailsUpdating, true);
    assert.equal(/enrichmentStatus/i.test(JSON.stringify(pendingPage)), false);

    await discoveredRepo.update(DISCOVERED_ID, {
      metadata: { enrichmentStatus: 'ready' },
    });
    const readyPage = await service.getPage(DISCOVERED_ID);
    assert.equal(readyPage.detailsUpdating, false);
  });

  it('catalog products always report detailsUpdating false', async () => {
    const { service } = createHarness();
    const page = await service.getPage(CATALOG_ID);
    assert.equal(page.detailsUpdating, false);
  });

  it('attaches original source attribution from the requested content source', async () => {
    const { service, sourceRepo } = createHarness();
    const created = await sourceRepo.insert({
      platform: 'instagram',
      externalId: 'ABC123',
      canonicalUrl: 'https://www.instagram.com/reel/ABC123/',
      mediaKind: 'VIDEO',
      processingStatus: 'READY',
      pipelineVersion: 'test',
    });
    await sourceRepo.replaceProducts(created.id, [
      {
        contentSourceId: created.id,
        position: 0,
        externalId: 'p1',
        name: 'Ceramic mug',
        brand: 'Acme',
        model: null,
        category: 'Home',
        price: '12',
        currency: 'USD',
        image: null,
        merchantUrl: 'https://shop.example/mug',
        confidence: 0.4,
        extractionMethod: 'ai_extract',
        sources: [],
        evidence: {},
        processorVersion: 'test',
        discoveredProductId: DISCOVERED_ID,
      },
    ]);

    const page = await service.getPage(DISCOVERED_ID, {
      contentSourceId: created.id,
      userImportId: '880e8400-e29b-41d4-a716-446655440001',
    });
    assert.equal(page.source?.kind, 'reel');
    assert.equal(page.source?.label, 'Found from this Reel');
    assert.equal(page.source?.url, 'https://www.instagram.com/reel/ABC123/');
    assert.equal(page.source?.userImportId, '880e8400-e29b-41d4-a716-446655440001');
    assert.equal(page.source?.contentSourceId, created.id);
    assert.equal(page.source?.collectionId, null);
  });

  it('links discovery source to a published collection for in-app reel playback', async () => {
    const sourceUrl = 'https://www.youtube.com/shorts/PIXEL10';
    const { service, sourceRepo } = createHarness([
      {
        id: 'rel-pixel',
        kind: 'short',
        label: 'YouTube Short',
        url: sourceUrl,
        title: 'Pixel discovery',
        thumbnailUrl: null,
        collectionId: 'col-pixel',
        creator: null,
        views: 0,
        saves: 0,
      },
    ]);
    const created = await bindSource(sourceRepo, {
      platform: 'youtube',
      externalId: 'PIXEL10',
      canonicalUrl: sourceUrl,
      catalogProductId: CATALOG_ID,
    });
    const page = await service.getPage(CATALOG_ID, { contentSourceId: created.id });
    assert.equal(page.source?.url, sourceUrl);
    assert.equal(page.source?.collectionId, 'col-pixel');
    assert.equal(page.source?.title, 'Pixel discovery');
    assert.equal(page.relatedMedia.some((item) => item.url === sourceUrl), false);
  });

  it('links discovery via video identity when collection URL form differs', async () => {
    const { service, sourceRepo } = createHarness([
      {
        id: 'rel-yt',
        kind: 'short',
        label: 'YouTube Short',
        url: 'https://youtu.be/dQw4w9WgXcQ',
        title: 'Same short',
        thumbnailUrl: null,
        collectionId: 'col-yt',
        creator: null,
        views: 0,
        saves: 0,
      },
    ]);
    const created = await bindSource(sourceRepo, {
      platform: 'youtube',
      externalId: 'dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      catalogProductId: CATALOG_ID,
    });
    const page = await service.getPage(CATALOG_ID, { contentSourceId: created.id });
    assert.equal(page.source?.collectionId, 'col-yt');
    assert.equal(page.source?.title, 'Same short');
  });

  it('exposes shoppingProductId for discovered products linked to catalogue', async () => {
    const discoveredRepo = new InMemoryDiscoveredProductRepository();
    discoveredRepo.seed({
      id: DISCOVERED_ID,
      identityKey: 'n_linkedpixel0001',
      name: 'Pixel 10',
      brand: 'Google',
      model: null,
      category: 'Phones',
      imageUrl: null,
      price: null,
      currency: null,
      merchant: null,
      merchantUrl: null,
      metadata: {},
      matchConfidence: null,
      completeness: null,
      processorVersion: 'test',
      catalogProductId: CATALOG_ID,
    });
    const service = new ProductPageService(
      { resolveActiveProduct: async () => null },
      { getById: (id) => new DiscoveredProductService(discoveredRepo).getById(id) },
      { getById: async () => null, listBoundSourceIds: async () => [] },
      { canShopCatalog: () => false },
      emptyRelatedMediaPort,
      {
        findReady: async () => ({
          overview: 'A clear take on the Pixel.',
          likes: ['Camera'],
          concerns: ['Price'],
          sources: [],
          rating: null,
          reviewCount: null,
        }),
      },
    );
    const page = await service.getPage(DISCOVERED_ID);
    assert.equal(page.shoppingProductId, CATALOG_ID);
    assert.equal(page.reviews?.overview, 'A clear take on the Pixel.');
  });

  it('omits missing image, price, and media rather than inventing them', async () => {
    const catalogRepo = new InMemoryCatalogRepository();
    catalogRepo.seed(
      baseProduct({
        id: CATALOG_ID,
        name: 'Bare item',
        status: 'ACTIVE',
        imageUrl: null,
        price: null,
        currency: null,
        merchant: null,
        merchantUrl: null,
        description: null,
        metadata: {},
      }),
    );
    const catalog = new CatalogService(catalogRepo);
    const service = new ProductPageService(
      { resolveActiveProduct: (id) => catalog.resolveActiveProduct(id) },
      { getById: async () => null },
      {
        getById: async () => null,
        listBoundSourceIds: async () => [],
      },
      { canShopCatalog: () => false },
      emptyRelatedMediaPort,
    );
    const page = await service.getPage(CATALOG_ID);
    assert.equal(page.heroImage, null);
    assert.equal(page.price, null);
    assert.equal(page.source, null);
    assert.equal(page.relatedMedia.length, 0);
    assert.equal(page.canShop, false);
    assert.equal(page.offers.length, 0);
  });

  it('keeps related media off the original source URL', async () => {
    const sourceUrl = 'https://www.youtube.com/shorts/dQw4w9WgXcQ';
    const { service, sourceRepo } = createHarness([
      {
        id: 'rel-1',
        kind: 'short',
        label: 'YouTube Short',
        url: sourceUrl,
        title: 'Same short',
        thumbnailUrl: null,
        collectionId: 'col-1',
        creator: null,
        views: 0,
        saves: 0,
      },
      {
        id: 'rel-2',
        kind: 'reel',
        label: 'Instagram Reel',
        url: 'https://www.instagram.com/reel/OTHER/',
        title: 'Other reel',
        thumbnailUrl: null,
        collectionId: 'col-2',
        creator: null,
        views: 0,
        saves: 0,
      },
    ]);
    const created = await sourceRepo.insert({
      platform: 'youtube',
      externalId: 'dQw4w9WgXcQ',
      canonicalUrl: sourceUrl,
      mediaKind: 'VIDEO',
      processingStatus: 'READY',
      pipelineVersion: 'test',
    });
    const page = await service.getPage(CATALOG_ID, { contentSourceId: created.id });
    assert.equal(page.source?.kind, 'short');
    assert.deepEqual(
      page.relatedMedia.map((item) => item.id),
      ['rel-2'],
    );
  });

  it('prefers the explicit source and falls back to a bound source', async () => {
    const { service, sourceRepo } = createHarness();
    const first = await bindSource(sourceRepo, {
      platform: 'instagram',
      externalId: 'FIRST11',
      canonicalUrl: 'https://www.instagram.com/reel/FIRST11/',
      catalogProductId: CATALOG_ID,
    });
    const second = await bindSource(sourceRepo, {
      platform: 'youtube',
      externalId: 'dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      catalogProductId: CATALOG_ID,
    });

    const fallback = await service.getPage(CATALOG_ID);
    assert.equal(fallback.source?.contentSourceId, first.id);

    const explicit = await service.getPage(CATALOG_ID, { contentSourceId: second.id });
    assert.equal(explicit.source?.contentSourceId, second.id);
    assert.ok(explicit.relatedMedia.some((item) => item.url.includes('FIRST11')));
    assert.equal(
      explicit.relatedMedia.some((item) => item.url.includes('dQw4w9WgXcQ')),
      false,
    );
  });

  it('drops duplicate and invalid related media', async () => {
    const { service } = createHarness([
      {
        id: 'dup-1',
        kind: 'short',
        label: 'YouTube Short',
        url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
        title: 'Short',
        thumbnailUrl: null,
        collectionId: 'col-1',
        creator: null,
        views: 0,
        saves: 0,
      },
      {
        id: 'dup-2',
        kind: 'short',
        label: 'YouTube Short',
        url: 'https://youtu.be/dQw4w9WgXcQ',
        title: 'Same video',
        thumbnailUrl: null,
        collectionId: 'col-2',
        creator: null,
        views: 0,
        saves: 0,
      },
      {
        id: 'bad',
        kind: 'page',
        label: 'Related page',
        url: 'javascript:alert(1)',
        title: 'Bad',
        thumbnailUrl: null,
        collectionId: null,
        creator: null,
        views: 0,
        saves: 0,
      },
    ]);
    const page = await service.getPage(CATALOG_ID);
    assert.deepEqual(
      page.relatedMedia.map((item) => item.id),
      ['dup-1'],
    );
  });

  it('hides media on a discovered product with no source relationship', async () => {
    const { service } = createHarness([
      {
        id: 'should-not-appear',
        kind: 'reel',
        label: 'Instagram Reel',
        url: 'https://www.instagram.com/reel/OTHER/',
        title: 'Other',
        thumbnailUrl: null,
        collectionId: 'col-9',
        creator: null,
        views: 0,
        saves: 0,
      },
    ]);
    const page = await service.getPage(DISCOVERED_ID);
    assert.equal(page.source, null);
    assert.equal(page.relatedMedia.length, 0);
  });

  it('projects multiple stored merchants without copying one price onto another', async () => {
    const catalogRepo = new InMemoryCatalogRepository();
    catalogRepo.seed(
      baseProduct({
        id: CATALOG_ID,
        name: 'WH-1000XM5',
        status: 'ACTIVE',
        price: '39990',
        currency: 'INR',
        merchant: 'Sony',
        merchantUrl: 'https://www.sony.com/headphones',
        metadata: {
          shopping_candidates: [
            {
              url: 'https://www.amazon.in/dp/XM5',
              merchant: 'Amazon',
              price: '34990',
              currency: 'INR',
            },
            {
              url: 'https://www.flipkart.com/sony-xm5/p/itm',
              merchant: 'Flipkart',
              price: '35499',
              currency: 'INR',
            },
            { url: 'https://www.sony.com/headphones', merchant: 'Sony' },
          ],
        },
      }),
    );
    const catalog = new CatalogService(catalogRepo);
    const service = new ProductPageService(
      { resolveActiveProduct: (id) => catalog.resolveActiveProduct(id) },
      { getById: async () => null },
      { getById: async () => null, listBoundSourceIds: async () => [] },
      { canShopCatalog: () => true },
      emptyRelatedMediaPort,
    );
    const page = await service.getPage(CATALOG_ID);
    assert.equal(page.offers.length, 3);
    assert.equal(page.price, null);
    assert.equal(page.offers[0]?.merchant, 'Amazon');
    assert.equal(page.offers[0]?.price, '34990');
    assert.equal(page.offers[1]?.merchant, 'Flipkart');
    assert.equal(page.offers[2]?.price, '39990');
    assert.ok(page.offers.every((offer) => offer.action === 'buy'));
    assert.equal(/verif|confidence|completeness|discovered/i.test(JSON.stringify(page)), false);
  });

  it('returns five valid merchants including a lower-scoring offer without a price', async () => {
    const catalogRepo = new InMemoryCatalogRepository();
    catalogRepo.seed(
      baseProduct({
        id: CATALOG_ID,
        name: 'WH-1000XM5',
        status: 'ACTIVE',
        price: null,
        currency: null,
        merchantUrl: null,
        metadata: {
          shopping_candidates: [
            {
              url: 'https://www.amazon.com/dp/A1',
              merchant: 'Amazon',
              price: '299',
              currency: 'USD',
              shoppingScore: 0.95,
            },
            {
              url: 'https://www.bestbuy.com/site/p/1',
              merchant: 'Best Buy',
              price: '309',
              currency: 'USD',
              shoppingScore: 0.8,
            },
            {
              url: 'https://www.samsung.com/us/audio/p',
              merchant: 'Samsung',
              price: '279',
              currency: 'USD',
              shoppingScore: 0.7,
            },
            {
              url: 'https://www.verizon.com/products/p',
              merchant: 'Verizon',
              shoppingScore: 0.4,
            },
            {
              url: 'https://www.bhphotovideo.com/c/product/1',
              merchant: 'B&H',
              price: '289',
              currency: 'USD',
              shoppingScore: 0.55,
            },
          ],
        },
      }),
    );
    const catalog = new CatalogService(catalogRepo);
    const service = new ProductPageService(
      { resolveActiveProduct: (id) => catalog.resolveActiveProduct(id) },
      { getById: async () => null },
      { getById: async () => null, listBoundSourceIds: async () => [] },
      { canShopCatalog: () => true },
      emptyRelatedMediaPort,
    );
    const page = await service.getPage(CATALOG_ID);
    assert.equal(page.offers.length, 5);
    assert.ok(page.offers.some((o) => o.merchant === 'Verizon' && o.price === null));
    assert.ok(page.offers.some((o) => o.merchant === 'Amazon' && o.price === '299'));
    assert.ok(page.offers.every((o) => o.action === 'buy'));
  });

  it('shows an unavailable merchant without a buying CTA', async () => {
    const catalogRepo = new InMemoryCatalogRepository();
    catalogRepo.seed(
      baseProduct({
        id: CATALOG_ID,
        name: 'Bare item',
        status: 'ACTIVE',
        merchantUrl: 'https://www.amazon.in/dp/XM5',
        merchant: 'Amazon',
        metadata: {
          offer: {
            merchant: 'Amazon',
            merchantUrl: 'https://www.amazon.in/dp/XM5',
            price: '34990',
            currency: 'INR',
            availability: 'OutOfStock',
          },
        },
      }),
    );
    const catalog = new CatalogService(catalogRepo);
    const service = new ProductPageService(
      { resolveActiveProduct: (id) => catalog.resolveActiveProduct(id) },
      { getById: async () => null },
      { getById: async () => null, listBoundSourceIds: async () => [] },
      { canShopCatalog: () => true },
      emptyRelatedMediaPort,
    );
    const page = await service.getPage(CATALOG_ID);
    assert.equal(page.offers[0]?.action, 'none');
    assert.equal(page.offers[0]?.availability, 'Out of stock');
  });

  it('does not invent a destination for a discovered product without a stored URL', async () => {
    const { discoveredRepo } = createHarness();
    discoveredRepo.seed({
      id: '770e8400-e29b-41d4-a716-446655440001',
      identityKey: 'n_nolink0001',
      name: 'Plain mug',
      brand: null,
      model: null,
      category: null,
      imageUrl: null,
      price: null,
      currency: null,
      merchant: 'Unknown shop',
      merchantUrl: null,
      metadata: {},
      matchConfidence: null,
      completeness: null,
      processorVersion: 'test',
    });
    const page = await new ProductPageService(
      { resolveActiveProduct: async () => null },
      { getById: (id) => new DiscoveredProductService(discoveredRepo).getById(id) },
      { getById: async () => null, listBoundSourceIds: async () => [] },
      { canShopCatalog: () => false },
      emptyRelatedMediaPort,
    ).getPage('770e8400-e29b-41d4-a716-446655440001');
    assert.equal(page.offers.some((offer) => offer.action !== 'none'), false);
    assert.equal(page.canShop, false);
    assert.equal(page.shoppingProductId, null);
  });

  it('projects a READY catalogue review and omits reviews when none exist', async () => {
    const withReview = new ProductPageService(
      { resolveActiveProduct: async () => baseProduct({ id: CATALOG_ID, name: 'WH-1000XM5', status: 'ACTIVE' }) },
      { getById: async () => null },
      { getById: async () => null, listBoundSourceIds: async () => [] },
      { canShopCatalog: () => true },
      emptyRelatedMediaPort,
      {
        findReady: async () => ({
          overview: 'Comfortable everyday headphones.',
          likes: ['Comfortable for long sessions'],
          concerns: ['Weaker isolation'],
          sources: [{ name: 'TechRadar', url: 'https://www.techradar.com/reviews/xm5' }],
          rating: null,
          reviewCount: null,
        }),
      },
    );
    const page = await withReview.getPage(CATALOG_ID);
    assert.equal(page.reviews?.overview, 'Comfortable everyday headphones.');
    assert.deepEqual(page.reviews?.likes, ['Comfortable for long sessions']);
    assert.equal(page.reviews?.rating, null);
    assert.equal(page.reviews?.reviewCount, null);
    assert.equal(/verif|confidence|generating|gemini/i.test(JSON.stringify(page.reviews)), false);

    const { service } = createHarness();
    const empty = await service.getPage(CATALOG_ID);
    assert.equal(empty.reviews, null);

    const discovered = await service.getPage(DISCOVERED_ID);
    assert.equal(discovered.reviews, null);
  });

  it('does not invent a product when the id is unknown', async () => {
    const { service } = createHarness();
    await assert.rejects(
      () => service.getPage('550e8400-e29b-41d4-a716-446655449999'),
      (err: unknown) => err instanceof ProductPageServiceError && err.statusCode === 404,
    );
  });
});


describe('public stored-data Product Page policy',()=>{
 it('preserves all stored buying options and country ordering without refresh or source traversal',async()=>{
  const product=baseProduct({id:CATALOG_ID,name:'Headphones',status:'ACTIVE',merchantUrl:'https://merchant.example/product',preferredShoppingUrl:'https://merchant.example/product',metadata:{shopping_candidates:[{url:'https://www.amazon.in/dp/B012345678',merchant:'Amazon India'},{url:'https://www.amazon.com/dp/B012345678',merchant:'Amazon US'}]}});
  let refreshes=0,sourceReads=0;
  const svc=new ProductPageService({resolveActiveProduct:async()=>product},{getById:async()=>null},
   {getById:async()=>{sourceReads++;return null;},listBoundSourceIds:async()=>{sourceReads++;return[];}},{canShopCatalog:()=>true},
   {listForCatalogProduct:async()=>[],listMatchingUrls:async()=>[]},undefined,
   {resolve:async()=>{refreshes++;return product.metadata;},isPending:()=>false});
  for(const country of ['IN','US','GB']){
   const publicPage=await svc.getPage(CATALOG_ID,{country,publicRead:true});
   assert.equal(refreshes,country==='IN'?0:country==='US'?1:2);assert.equal(publicPage.detailsUpdating,false);assert.equal(publicPage.source,null);
   const standard=await svc.getPage(CATALOG_ID,{country});assert.deepEqual(publicPage.offers,standard.offers);assert.equal(publicPage.canShop,standard.canShop);
  }
  assert.equal(refreshes,3);assert.equal(sourceReads,3);
 });
 it('filters signed private images from the public projection',async()=>{
  const {service,catalogRepo}=createHarness();
  await catalogRepo.update(CATALOG_ID,{imageUrl:'https://x.supabase.co/storage/v1/object/sign/find-private-images/a?token=canary'});
  const page=await service.getPage(CATALOG_ID,{publicRead:true});assert.equal(page.heroImage,null);assert.deepEqual(page.galleryImages,[]);assert.doesNotMatch(JSON.stringify(page),/token=canary/);
 });
});

it('compact responses preserve exact catalog and discovered offers without page content', async () => {
  const { service } = createHarness();
  for (const id of [CATALOG_ID, DISCOVERED_ID]) {
    for (const publicRead of [true, false]) {
      const query = { country: 'IN', publicRead };
      const page = await service.getPage(id, query);
      const compact = await service.getOffers(id, query);
      assert.deepEqual(compact.offers, page.offers);
      assert.equal(compact.country, 'IN');
      assert.equal(Boolean(compact.detailsUpdating), Boolean(page.detailsUpdating));
      assert.equal('relatedMedia' in compact, false);
      assert.equal('title' in compact, false);
    }
  }
  await assert.rejects(service.getOffers('missing'), /not found/i);
});
