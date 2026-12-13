import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { CatalogService } from '../../catalog/CatalogService';
import { InMemoryCatalogRepository } from '../../catalog/InMemoryCatalogRepository';
import { CartService } from '../../cart/CartService';
import { InMemoryCartRepository } from '../../cart/InMemoryCartRepository';
import type { CatalogCartPort, DiscoveredCartPort } from '../../cart/ports';
import { DiscoveredProductService } from '../../discovered/DiscoveredProductService';
import { InMemoryDiscoveredProductRepository } from '../../discovered/InMemoryDiscoveredProductRepository';
import { getProductIntelligenceConfig } from '../../product-intelligence/config';
import type { CatalogProduct, SearchResult } from '../../product-intelligence/domain/types';
import { ProductResolver } from '../../product-intelligence/resolver/ProductResolver';
import { InMemoryContentSourceRepository } from '../InMemoryContentSourceRepository';
import { InMemoryUserImportRepository } from '../../user-import/InMemoryUserImportRepository';
import type { InsertContentSourceProductRow } from '../domain/types';
import { getPdpSearchHints } from '../../product-intelligence/search/pdpSearchHints';
import type { PdpRankHints } from '../../product-intelligence/search/PdpRanker';
import { readMerchantPageEvidence } from '../../pipeline/merchantPageEvidence';
import { canonicalizeProductUrl } from '../../pipeline/urlCanonicalization';
import { projectPageOffers } from '../../product-page/domain/offers';
import { discoveredShoppingSource, listStoredShoppingDestinations } from '../../shopping/storedDestinations';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DetectedObject, ProductCandidate } from '../../domain/types';
import type { SearchStrategy } from '../../product-intelligence/interfaces/ProductSearchProvider';
import { TavilyEnrichedPdpSearchStrategy } from '../../product-intelligence/search/TavilyEnrichedPdpSearchStrategy';
import { MerchantEnrichmentService } from '../../product-intelligence/enrichment/MerchantEnrichmentService';
import { SerperSearchProvider } from '../../product-intelligence/search/SerperSearchProvider';
import { createImageExtractionAdapter } from './imageAdapter';
import {verifyMerchantTap} from './merchantActionIntegration';
import {createVideoExtractionAdapter} from './videoAdapter';
import {runProgressiveExtract} from '../../stages/progressiveExtract';
import { mapExtractedProducts } from './mapCandidates';
import { imageDigest } from '../../user-import/media/contracts';
import type { PrivateImageService } from '../../user-import/media/service';
import { ContentSourceResolutionService } from './ContentSourceResolutionService';

const CATALOG_XM5 = '550e8400-e29b-41d4-a716-446655440201';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function catalogProduct(
  partial: Partial<CatalogProduct> & Pick<CatalogProduct, 'id' | 'name'>,
): CatalogProduct {
  return {
    canonicalSlug: partial.canonicalSlug ?? `slug-${partial.id.slice(0, 8)}`,
    brand: partial.brand ?? 'Sony',
    normalizedName: partial.normalizedName ?? partial.name.toLowerCase(),
    model: partial.model ?? 'WH-1000XM5',
    category: partial.category ?? 'headphones',
    description: partial.description ?? null,
    imageUrl: partial.imageUrl ?? null,
    merchant: partial.merchant ?? 'Shop',
    merchantUrl: partial.merchantUrl ?? 'https://shop.example/xm5',
    preferredShoppingUrl: partial.preferredShoppingUrl ?? 'https://shop.example/xm5',
    affiliateUrl: partial.affiliateUrl ?? null,
    shoppingProvider: partial.shoppingProvider ?? 'merchant',
    currency: partial.currency ?? 'USD',
    price: partial.price ?? '300',
    status: partial.status ?? 'ACTIVE',
    verificationStatus: partial.verificationStatus ?? 'VERIFIED',
    verificationProvider: partial.verificationProvider ?? 'catalog',
    verificationSource: partial.verificationSource ?? 'catalog',
    verificationVersion: partial.verificationVersion ?? 'v1',
    lastVerifiedAt: partial.lastVerifiedAt ?? new Date().toISOString(),
    aiConfidence: partial.aiConfidence ?? 0.9,
    matchConfidence: partial.matchConfidence ?? 0.9,
    verificationConfidence: partial.verificationConfidence ?? 0.9,
    mergedIntoId: partial.mergedIntoId ?? null,
    metadata: partial.metadata ?? {},
    ...partial,
  };
}

function candidate(
  contentSourceId: string,
  partial: Partial<InsertContentSourceProductRow> & { name: string; externalId: string; position: number },
): InsertContentSourceProductRow {
  return {
    contentSourceId,
    brand: partial.brand ?? null,
    model: partial.model ?? null,
    category: partial.category ?? 'headphones',
    price: partial.price ?? null,
    currency: partial.currency ?? null,
    image: partial.image ?? null,
    merchantUrl: partial.merchantUrl ?? null,
    confidence: partial.confidence ?? 0.9,
    extractionMethod: partial.extractionMethod ?? 'ai_extract',
    sources: partial.sources ?? ['METADATA'],
    evidence: partial.evidence ?? { sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    processorVersion: partial.processorVersion ?? 'test',
    ...partial,
  };
}

async function insertSource(repo: InMemoryContentSourceRepository, externalId: string) {
  return repo.insert({
    platform: 'youtube',
    externalId,
    canonicalUrl: `https://www.youtube.com/watch?v=${externalId}`,
    mediaKind: 'VIDEO',
    processingStatus: 'PROCESSING',
    pipelineVersion: 'test',
  });
}

async function addImport(
  imports: InMemoryUserImportRepository,
  userId: string,
  contentSourceId: string,
  url: string,
) {
  return imports.insert({
    userId,
    rawInput: url,
    sourceUrl: url,
    normalizedUrl: url,
    dedupeKey: `${userId}:${url}`,
    platform: 'youtube',
    contentSourceId,
    status: 'RECEIVED',
  });
}

function assertNoStashRows(harness: {
  discoveredRepo: InMemoryDiscoveredProductRepository;
  cartRepo: InMemoryCartRepository;
}): void {
  assert.equal(harness.discoveredRepo.products.size, 0);
  assert.equal(harness.cartRepo.items.size, 0);
}

function createHarness(opts?: {
  search?: () => Promise<SearchResult>;
  strategy?: SearchStrategy;
  commerceCountry?: string;
  catalogFixture?: CatalogProduct;
  onHints?: (hints: PdpRankHints) => void;
}) {
  const catalogRepo = new InMemoryCatalogRepository();
  catalogRepo.seed(
    catalogProduct({
      id: CATALOG_XM5,
      name: 'Sony WH-1000XM5',
      normalizedName: 'sony wh 1000xm5',
    }),
  );
  if (opts?.catalogFixture) catalogRepo.seed(opts.catalogFixture);
  const catalog = new CatalogService(catalogRepo);
  const discoveredRepo = new InMemoryDiscoveredProductRepository();
  const discovered = new DiscoveredProductService(discoveredRepo);
  const cartRepo = new InMemoryCartRepository();
  const catalogPort: CatalogCartPort = {
    resolveActiveProduct: (id) => catalog.resolveActiveProduct(id),
    getById: (id) => catalog.getById(id),
    async getProductsByIds(ids) {
      const map = new Map<string, CatalogProduct>();
      for (const id of ids) {
        const p = await catalog.getById(id);
        if (p) map.set(id, p);
      }
      return map;
    },
  };
  const discoveredPort: DiscoveredCartPort = { getById: (id) => discovered.getById(id) };
  const cart = new CartService(cartRepo, catalogPort, discoveredPort);

  let searched = 0;
  const resolver = new ProductResolver(
    catalog,
    opts?.strategy ?? {
      async search(): Promise<SearchResult> {
        searched += 1;
        if (opts?.search) return opts.search();
        return { kind: 'Succeeded', provider: 'mock', candidates: [] };
      },
    },
    { async updateResolution() {} },
    { async write() {} },
    { ...getProductIntelligenceConfig(), enabled: true, backgroundResolve: false },
    null,
    'content-source',
  );

  const sources = new InMemoryContentSourceRepository();
  const imports = new InMemoryUserImportRepository();
  const service = new ContentSourceResolutionService(
    sources,
    discovered,
    {
      resolveForUserImport: async (drafts) => {
        opts?.onHints?.(getPdpSearchHints());
        return resolver.resolveForUserImport(drafts);
      },
      getCatalogProduct: (id) => catalog.getById(id),
    },
    {
      ...(opts?.commerceCountry ? { findById: (id: string) => imports.findById(id) } : {}),
      listByContentSourceId: async (id) =>
        (await imports.listByContentSourceId(id)).map((row) => ({ id: row.id, userId: row.userId })),
    },
    cart,
    opts?.commerceCountry ? { getCommerceCountry: async () => opts.commerceCountry ?? null } : null,
  );

  return {
    service,
    sources,
    imports,
    catalogRepo,
    discoveredRepo,
    cart,
    cartRepo,
    searched: () => searched,
  };
}

describe('ContentSourceResolutionService', () => {
  it('binds a catalogue hit to catalog_products and fans into each user Bag', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'hitVideo');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Sony WH-1000XM5',
        brand: 'Sony',
        model: 'WH-1000XM5',
        merchantUrl: 'https://shop.example/xm5',
      }),
    ]);
    const importA = await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    const importB = await addImport(harness.imports, USER_B, source.id, source.canonicalUrl!);

    await harness.service.resolveAndFanOut(source.id);

    const products = await harness.sources.listProducts(source.id);
    assert.equal(products.length, 1);
    assert.equal(products[0]?.catalogProductId, CATALOG_XM5);
    assert.equal(products[0]?.discoveredProductId, null);
    assert.equal(harness.catalogRepo.all().length, 1);
    assert.equal(harness.discoveredRepo.products.size, 0);

    const bagA = await harness.cart.getCart(USER_A);
    const bagB = await harness.cart.getCart(USER_B);
    assert.equal(bagA.itemCount, 1);
    assert.equal(bagB.itemCount, 1);
    assert.equal(bagA.items[0]?.catalogProductId, CATALOG_XM5);
    assert.equal(bagA.items[0]?.source?.contentSourceId, source.id);
    assert.equal(bagA.items[0]?.source?.userImportId, importA.id);
    assert.equal(bagB.items[0]?.source?.userImportId, importB.id);
    assert.equal(bagA.items[0]?.source?.surface, 'USER_IMPORT');
    assert.equal(bagA.items[0]?.product?.category, 'electronics');
  });

  it('does not persist a product when every search candidate is rejected', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'missVideo');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Acme GX1 Headphones',
        brand: 'Acme',
        model: 'GX1',
        category: 'headphones',
        merchantUrl: 'https://shop.example/rejected',
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);

    const attached = await harness.service.resolveAndFanOut(source.id);

    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products[0]?.catalogProductId, null);
    assert.equal(products[0]?.discoveredProductId, null);
    assertNoStashRows(harness);
  });

  it('leaves a vision-only hallucination unbound', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'visionOnly');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Invented Headset',
        brand: 'Nope',
        model: 'X1',
        sources: ['VISION'],
        merchantUrl: 'https://www.amazon.com/dp/B0FAKEHALLUC',
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 0);
    assert.equal(harness.searched(), 0);
    assertNoStashRows(harness);
  });

  it('does not attach a GPT-only web page', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'gptWeb');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Guessed Dress',
        brand: 'Zara',
        extractionMethod: 'merchant_enrichment',
        sources: [],
        evidence: { identitySource: 'tavily_gpt' },
        merchantUrl: 'https://www.zara.com/us/en/satin-midi-dress-p1.html',
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 0);
    assert.equal(harness.searched(), 0);
    assertNoStashRows(harness);
  });

  it('does not bind a VERIFIED catalog row whose merchant URL is a different product', async () => {
    const harness = createHarness();
    const neudisUrl = 'https://www.amazon.com/NEUDIS-Women-Satin-Dress/dp/B0NEUDIS01';
    harness.catalogRepo.seed(
      catalogProduct({
        id: '550e8400-e29b-41d4-a716-446655440299',
        name: 'NEUDIS Women Satin Dress',
        brand: 'NEUDIS',
        model: null,
        normalizedName: 'neudis women satin dress',
        merchantUrl: neudisUrl,
        preferredShoppingUrl: neudisUrl,
        category: 'fashion',
      }),
    );
    const source = await insertSource(harness.sources, 'wrongUrl');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Zara Satin Midi Dress',
        brand: 'Zara',
        category: 'fashion',
        merchantUrl: neudisUrl,
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 0);
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products[0]?.catalogProductId, null);
    assertNoStashRows(harness);
  });

  it('does not bind a brand+model catalog row that fails identity', async () => {
    const harness = createHarness();
    harness.catalogRepo.seed(
      catalogProduct({
        id: '550e8400-e29b-41d4-a716-446655440288',
        name: 'Acme Phone Case',
        brand: 'Acme',
        model: 'GX9',
        normalizedName: 'acme phone case',
        merchantUrl: 'https://shop.example/case',
        preferredShoppingUrl: 'https://shop.example/case',
        category: 'electronics',
      }),
    );
    const source = await insertSource(harness.sources, 'wrongModelRow');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Acme GX9 Headphones',
        brand: 'Acme',
        model: 'GX9',
        category: 'headphones',
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 0);
    assertNoStashRows(harness);
  });

  it('passes the same identity expectation into resolve, not an empty hint store', async () => {
    let seen: PdpRankHints | undefined;
    const harness = createHarness({ onHints: (hints) => { seen = hints; } });
    const source = await insertSource(harness.sources, 'hints');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Bose SoundLink Max',
        brand: 'Bose',
        model: 'SoundLink Max',
        category: 'electronics',
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    await harness.service.resolveAndFanOut(source.id);
    assert.equal(seen?.brand, 'Bose');
    assert.match(seen?.name ?? '', /bose soundlink max/i);
    assert.match(seen?.model ?? '', /soundlink max/i);
    assert.ok(seen?.category);
    assert.notEqual(JSON.stringify(seen), '{}');
  });

  it('attaches one validated product and leaves the rejected sibling unbound', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'mixed');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Sony WH-1000XM5',
        brand: 'Sony',
        model: 'WH-1000XM5',
        merchantUrl: 'https://shop.example/xm5',
      }),
      candidate(source.id, {
        position: 2,
        externalId: 'p2',
        name: 'Acme GX1 Headphones',
        brand: 'Acme',
        model: 'GX1',
        sources: ['TRANSCRIPT'],
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 1);
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products[0]?.catalogProductId, CATALOG_XM5);
    assert.equal(products[1]?.discoveredProductId, null);
    assert.equal(harness.discoveredRepo.products.size, 0);
    assert.equal(harness.cartRepo.items.size, 1);
  });

  it('does not duplicate a Bag item when the same catalog product arrives from a second source', async () => {
    const harness = createHarness();
    const first = await insertSource(harness.sources, 'srcOne');
    const second = await insertSource(harness.sources, 'srcTwo');
    const row = {
      position: 1 as const,
      externalId: 'p1',
      name: 'Sony WH-1000XM5',
      brand: 'Sony',
      model: 'WH-1000XM5',
      merchantUrl: 'https://shop.example/xm5',
    };
    await harness.sources.replaceProducts(first.id, [candidate(first.id, row)]);
    await harness.sources.replaceProducts(second.id, [candidate(second.id, { ...row, externalId: 'p2' })]);
    await addImport(harness.imports, USER_A, first.id, first.canonicalUrl!);
    await addImport(harness.imports, USER_A, second.id, second.canonicalUrl!);
    await harness.service.resolveAndFanOut(first.id);
    await harness.service.resolveAndFanOut(second.id);
    assert.equal(harness.discoveredRepo.products.size, 0);
    assert.equal(harness.cartRepo.items.size, 1);
  });

  it('fans one catalog product out to every importer', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'crowd');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Sony WH-1000XM5',
        brand: 'Sony',
        model: 'WH-1000XM5',
        merchantUrl: 'https://shop.example/xm5',
      }),
    ]);
    for (let i = 0; i < 100; i += 1) {
      const userId = `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`;
      await addImport(harness.imports, userId, source.id, source.canonicalUrl!);
    }
    assert.equal(await harness.service.resolveAndFanOut(source.id), 1);
    assert.equal(harness.discoveredRepo.products.size, 0);
    assert.equal(harness.cartRepo.items.size, 100);
  });

  it('is idempotent when resolveAndFanOut runs twice', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'again');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Sony WH-1000XM5',
        brand: 'Sony',
        model: 'WH-1000XM5',
        merchantUrl: 'https://shop.example/xm5',
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    await harness.service.resolveAndFanOut(source.id);
    await harness.service.resolveAndFanOut(source.id);
    assert.equal(harness.discoveredRepo.products.size, 0);
    assert.equal(harness.cartRepo.items.size, 1);
  });

  it('does not attach a contradictory search page', async () => {
    const pages: Record<string, { title: string; brand: string; url: string }> = {
      brand: {
        title: 'NEUDIS Women Satin Midi Dress',
        brand: 'NEUDIS',
        url: 'https://www.amazon.com/NEUDIS-Women-Satin-Dress/dp/B0NEUDIS01',
      },
      model: {
        title: 'Bose SoundLink Mini',
        brand: 'Bose',
        url: 'https://www.bose.com/soundlink-mini',
      },
      color: {
        title: 'Zara Black Satin Midi Dress',
        brand: 'Zara',
        url: 'https://www.zara.com/black-satin-midi-dress-p1.html',
      },
      type: {
        title: 'Zara Satin Headphones',
        brand: 'Zara',
        url: 'https://www.zara.com/satin-headphones-p1.html',
      },
    };
    const expectations = {
      brand: { name: 'Zara Satin Midi Dress', brand: 'Zara', model: null, category: 'fashion' },
      model: { name: 'Bose SoundLink Max', brand: 'Bose', model: 'SoundLink Max', category: 'electronics' },
      color: { name: 'Zara Olive Satin Midi Dress', brand: 'Zara', model: null, category: 'fashion' },
      type: { name: 'Zara Satin Midi Dress', brand: 'Zara', model: null, category: 'fashion' },
    };
    for (const key of ['brand', 'model', 'color', 'type'] as const) {
      const page = pages[key];
      const harness = createHarness({
        search: async () => ({
          kind: 'Succeeded',
          provider: 'mock',
          candidates: [
            {
              merchant: 'shop',
              merchantUrl: page.url,
              title: page.title,
              image: 'https://img.example/p.jpg',
              score: 0.95,
              brand: page.brand,
              price: '40',
              currency: 'USD',
              pdpScore: 0.8,
              pdpVerdict: 'pdp' as const,
              enrichmentSucceeded: true,
              sourceType: 'OFFICIAL' as const,
              pageType: 'PRODUCT' as const,
              capabilities: { metadata: true, commerce: true, specifications: true, images: true, evidence: true },
            },
          ],
        }),
      });
      const source = await insertSource(harness.sources, `bad-${key}`);
      await harness.sources.replaceProducts(source.id, [
        candidate(source.id, {
          position: 1,
          externalId: 'p1',
          ...expectations[key],
          sources: ['TRANSCRIPT'],
        }),
      ]);
      await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
      assert.equal(await harness.service.resolveAndFanOut(source.id), 0, key);
      assertNoStashRows(harness);
    }
  });

  it('does not attach when search or enrichment fails', async () => {
    for (const mode of ['provider', 'enrichment'] as const) {
      const harness = createHarness({
        search: async () =>
          mode === 'provider'
            ? { kind: 'Failed', provider: 'mock', errorKind: 'unknown', message: 'serper down' }
            : {
                kind: 'Succeeded',
                provider: 'mock',
                candidates: [
                  {
                    merchant: 'shop',
                    merchantUrl: 'https://shop.example/p',
                    title: 'Acme GX1 Headphones',
                    image: null,
                    score: 0.9,
                    brand: 'Acme',
                    pdpScore: 0,
                    pdpVerdict: 'uncertain' as const,
                    enrichmentSucceeded: false,
                  },
                ],
              },
      });
      const source = await insertSource(harness.sources, mode);
      await harness.sources.replaceProducts(source.id, [
        candidate(source.id, {
          position: 1,
          externalId: 'p1',
          name: 'Acme GX1 Headphones',
          brand: 'Acme',
          model: 'GX1',
          sources: ['OCR'],
        }),
      ]);
      await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
      assert.equal(await harness.service.resolveAndFanOut(source.id), 0, mode);
      assertNoStashRows(harness);
    }
  });

  it('does not attach an ambiguous generic name', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'generic');
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Dress',
        brand: null,
        model: null,
        sources: ['METADATA'],
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 0);
    assert.equal(harness.searched(), 0);
    assertNoStashRows(harness);
  });

  it('does not bag a pre-bound catalog row that fails the same identity expectation', async () => {
    const harness = createHarness();
    const wrongId = '550e8400-e29b-41d4-a716-446655440277';
    harness.catalogRepo.seed(
      catalogProduct({
        id: wrongId,
        name: 'Sony WH-1000XM4',
        brand: 'Sony',
        model: 'WH-1000XM4',
        normalizedName: 'sony wh 1000xm4',
        merchantUrl: 'https://shop.example/xm4',
        preferredShoppingUrl: 'https://shop.example/xm4',
      }),
    );
    const source = await insertSource(harness.sources, 'prebound');
    const [row] = await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: 'Sony WH-1000XM5',
        brand: 'Sony',
        model: 'WH-1000XM5',
        merchantUrl: 'https://shop.example/xm5',
      }),
    ]);
    await harness.sources.bindProductResolution(row!.id, {
      catalogProductId: wrongId,
      discoveredProductId: null,
    });
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 1);
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products[0]?.catalogProductId, CATALOG_XM5);
    assert.equal(harness.discoveredRepo.products.size, 0);
    assert.equal(harness.cartRepo.items.size, 1);
    assert.equal(harness.cartRepo.items.values().next().value?.catalogProductId, CATALOG_XM5);
  });

  it('drops a pre-bound discovered product that contradicts the expectation and does not create another', async () => {
    const harness = createHarness();
    const source = await insertSource(harness.sources, 'prediscovered');
    const [row] = await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p1',
        name: "Levi's 501 Black Jeans",
        brand: "Levi's",
        model: '501',
        category: 'fashion',
        sources: ['OCR'],
      }),
    ]);
    const discovered = new DiscoveredProductService(harness.discoveredRepo);
    const saved = await discovered.getOrCreate(
      {
        name: "Levi's Grey Jogger",
        brand: "Levi's",
        model: null,
        category: 'fashion',
        imageUrl: null,
        price: null,
        currency: null,
        merchant: 'myntra',
        merchantUrl: 'https://www.myntra.com/grey-jogger/p/itm123',
        identityKey: 'jogger-prebound',
        metadata: {},
        matchConfidence: null,
        completeness: null,
      },
      'v1',
    );
    await harness.sources.bindProductResolution(row!.id, {
      catalogProductId: null,
      discoveredProductId: saved.record.id,
    });
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    assert.equal(await harness.service.resolveAndFanOut(source.id), 0);
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products[0]?.discoveredProductId, null);
    assert.equal(products[0]?.catalogProductId, null);
    assert.equal(harness.discoveredRepo.products.size, 1);
    assert.equal(harness.cartRepo.items.size, 0);
  });

  function linePage(title: string, brand: string, merchantUrl: string) {
    return {
      merchant: 'amazon.com',
      merchantUrl,
      title,
      image: 'https://img.example/p.jpg',
      score: 1,
      brand,
      price: '180',
      currency: 'USD',
      pdpScore: 0.9,
      pdpVerdict: 'pdp' as const,
      enrichmentSucceeded: true,
      enrichmentMeta: { merchantPageIdentity: { title, brand } },
      sourceType: 'MARKETPLACE' as const,
      pageType: 'PRODUCT' as const,
      capabilities: {
        metadata: true,
        commerce: true,
        specifications: true,
        images: true,
        evidence: true,
      },
    };
  }

  async function resolveLine(
    name: string,
    extra: Partial<InsertContentSourceProductRow>,
    search: () => Promise<SearchResult>,
  ) {
    let hints: PdpRankHints | undefined;
    const harness = createHarness({
      onHints: (value) => {
        hints = value;
      },
      search,
    });
    const source = await insertSource(harness.sources, name.replace(/\s+/g, '').slice(0, 24));
    await harness.sources.replaceProducts(source.id, [
      candidate(source.id, {
        position: 1,
        externalId: 'p-line',
        name,
        brand: extra.brand ?? 'Nike',
        model: extra.model ?? null,
        category: extra.category ?? 'fashion',
        sources: ['METADATA'],
        confidence: 0.9,
        ...extra,
      }),
    ]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    const attached = await harness.service.resolveAndFanOut(source.id);
    return { harness, attached, hints };
  }

  it('attaches a brand-backed line when the PDP is the same product', async () => {
    const { harness, attached, hints } = await resolveLine('Mind Shoes', { brand: 'Nike', model: null }, async () => ({
      kind: 'Succeeded',
      provider: 'mock',
      candidates: [
        linePage(
          'Nike Mind Shoes',
          'Nike',
          'https://www.amazon.com/Nike-Mind-Shoes/dp/B0MIND001',
        ),
      ],
    }));
    assert.equal(hints?.brand, 'Nike');
    assert.equal(hints?.name, 'Mind Shoes');
    assert.equal(hints?.model ?? null, null);
    assert.equal(attached, 1);
    assert.equal(harness.searched(), 1);
    assert.equal(harness.discoveredRepo.products.size, 1);
    assert.equal(harness.cartRepo.items.size, 1);
    const saved = [...harness.discoveredRepo.products.values()][0];
    assert.match(saved?.name ?? '', /mind/i);
    assert.equal(saved?.brand, 'Nike');
  });

  it('does not stash a brand-backed line when the PDP is a different brand', async () => {
    const { harness, attached } = await resolveLine('Mind Shoes', { brand: 'Nike' }, async () => ({
      kind: 'Succeeded',
      provider: 'mock',
      candidates: [
        linePage(
          'Adidas Mind Shoes',
          'Adidas',
          'https://www.adidas.com/mind-shoes/p/mind1',
        ),
      ],
    }));
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    assertNoStashRows(harness);
  });

  it('does not stash a searchable model when the PDP names a different model', async () => {
    const { harness, attached } = await resolveLine(
      'Sony WH-1000XM6',
      { brand: 'Sony', model: 'WH-1000XM6', category: 'electronics' },
      async () => ({
        kind: 'Succeeded',
        provider: 'mock',
        candidates: [
          linePage(
            'Sony WH-1000XM4 Wireless Headphones',
            'Sony',
            'https://www.amazon.com/Sony-WH-1000XM4/dp/B0XM4MODEL',
          ),
        ],
      }),
    );
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    assertNoStashRows(harness);
  });

  it('does not stash a brand-backed line when the PDP names another color', async () => {
    const { harness, attached } = await resolveLine(
      'Mind Shoes Black',
      { brand: 'Nike' },
      async () => ({
        kind: 'Succeeded',
        provider: 'mock',
        candidates: [
          linePage(
            'Nike Mind Shoes White',
            'Nike',
            'https://www.nike.com/mind-shoes-white/p/white1',
          ),
        ],
      }),
    );
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    assertNoStashRows(harness);
  });

  it('does not stash a brand-backed line when the PDP is a different product type', async () => {
    const { harness, attached } = await resolveLine('Mind Shoes', { brand: 'Nike' }, async () => ({
      kind: 'Succeeded',
      provider: 'mock',
      candidates: [
        linePage(
          'Nike Mind Jacket',
          'Nike',
          'https://www.nike.com/mind-jacket/p/jacket1',
        ),
      ],
    }));
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    assertNoStashRows(harness);
  });

  it('does not stash a brand-backed line when no PDP names that line', async () => {
    const { harness, attached } = await resolveLine('Mind Shoes', { brand: 'Nike' }, async () => ({
      kind: 'Succeeded',
      provider: 'mock',
      candidates: [
        linePage(
          'Nike Pegasus Shoes',
          'Nike',
          'https://www.nike.com/pegasus-shoes/p/pegasus',
        ),
      ],
    }));
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    assertNoStashRows(harness);
  });

  it('does not stash a brand-backed line when search fails', async () => {
    const { harness, attached } = await resolveLine('Mind Shoes', { brand: 'Nike' }, async () => ({
      kind: 'Failed',
      errorKind: 'quota',
      message: '429',
      provider: 'mock',
    }));
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 1);
    assertNoStashRows(harness);
  });

  for (const pageModel of ['WH-1000XM5', 'WH-1000XM4', null]) {
    it(`checks a Gemini headphone observation against an independent page (model ${pageModel})`,async()=>{
      const title='Sony WH-1000XM5 black headphones';
      const url='https://www.amazon.com/Sony-Headphones/dp/B000000005';
      const page={...linePage(title,'Sony',url),model:pageModel,
        enrichmentMeta:{merchantPageIdentity:{title,brand:'Sony',model:pageModel}}};
      const {harness,attached}=await resolveLine('black headphones',{
        brand:'Sony',model:'WH-1000XM5',category:'headphones',sources:['VISION'],
        evidence:{videoIdentityEvidence:'gemini_visual',identification:{kind:'possible'},
          observation:{version:1,productType:'headphones',attributes:[],identifiers:[]}},
      },async()=>({kind:'Succeeded',provider:'fixture',candidates:[page]}));
      assert.equal(harness.searched(),1,'the existing Sony catalog row cannot skip the merchant page');
      assert.equal(attached,pageModel==='WH-1000XM5'?1:0);
      assert.equal(harness.cartRepo.items.size,attached);
    });
  }

  it('still does not search or stash a generic brand and product type', async () => {
    const { harness, attached } = await resolveLine('Nike Shoe', { brand: 'Nike' }, async () => ({
      kind: 'Succeeded',
      provider: 'mock',
      candidates: [
        linePage('Nike Shoe', 'Nike', 'https://www.nike.com/shoe/p/generic'),
      ],
    }));
    assert.equal(attached, 0);
    assert.equal(harness.searched(), 0);
    assertNoStashRows(harness);
  });

  it('calls CartService.addItem from exactly one site', () => {
    const src = readFileSync(join(__dirname, 'ContentSourceResolutionService.ts'), 'utf8');
    assert.equal((src.match(/this\.cart\.addItem\(/g) ?? []).length, 1);
    assert.doesNotMatch(src, /resolveForUserImportFast\(/);
  });
});


it('Find foundations defer one importer save failure without failing extraction or repeating search', async () => {
    const h = createHarness();
    const source = await insertSource(h.sources, 'find-fixture');
    const imported = await addImport(h.imports, USER_A, source.id, source.canonicalUrl!);
    await addImport(h.imports, USER_B, source.id, source.canonicalUrl!);
    await h.sources.replaceProducts(source.id, [candidate(source.id, {
      name: 'Sony WH-1000XM5', brand: 'Sony', model: 'WH-1000XM5', externalId: 'fixture', position: 0,
      catalogProductId: CATALOG_XM5,
    })]);
    const add = h.cart.addItem.bind(h.cart);
    let failing = true;
    h.cart.addItem = async (user, input) => {
      assert.equal(input.automatic, true);
      if (failing && user === USER_A) throw new Error('fixture membership unavailable');
      return add(user, input);
    };
    assert.equal(await h.service.resolveAndFanOut(source.id, imported.id), 1);
    assert.equal((await h.cart.getCart(USER_A)).itemCount, 0);
    assert.equal((await h.cart.getCart(USER_B)).itemCount, 1);
    await assert.rejects(h.service.fanOutUser(imported), /delivery incomplete/);
    failing = false;
    await h.service.fanOutUser(imported);
    assert.equal((await h.cart.getCart(USER_A)).itemCount, 1);
    assert.equal(h.searched(), 0);
});

it('possible fashion hypotheses never resolve or automatically enter Stash even when metadata names a brand', async()=>{
  const harness=createHarness();
  const source=await insertSource(harness.sources,'possible-jacket');
  await harness.sources.replaceProducts(source.id,[candidate(source.id,{position:1,externalId:'jacket',name:'Levi denim jacket',brand:'Levi',sources:['METADATA'],evidence:{identification:{version:1,kind:'possible',reason:'exact_style_unconfirmed'}}})]);
  await addImport(harness.imports,USER_A,source.id,source.canonicalUrl!);
  assert.equal(await harness.service.resolveAndFanOut(source.id),0);
  assert.equal(harness.searched(),0);
  assertNoStashRows(harness);
  assert.equal((await harness.sources.listProducts(source.id)).length,1,'useful hypothesis remains');
});

for(const identity of [
  {name:'UNIQLO Denim Trucker Jacket',brand:'UNIQLO',model:'484402',title:'Unisex Denim Trucker Jacket',url:'https://www.uniqlo.com/us/en/products/E484402-000/00'},
  {name:"Levi's Relaxed Fit Trucker Jacket",brand:"Levi's",model:'A57820104',title:'Relaxed Trucker Jacket - Dark Wash',url:'https://www.levi.com/US/en_US/clothing/men/outerwear/relaxed-trucker-jacket/p/A57820104'},
]) it(`recorded ${identity.brand} discovery binds exact identity and automatically saves through the existing service`,async()=>{
  const harness=createHarness({search:async()=>({kind:'Succeeded',provider:'recorded-serper',candidates:[],merchantEvidence:[{url:identity.url,discovery:{title:identity.title,provider:'recorded-serper'},pageRead:'NOT_ATTEMPTED'}]})});
  const source=await insertSource(harness.sources,identity.model);
  await harness.sources.replaceProducts(source.id,[candidate(source.id,{position:1,externalId:identity.model,...identity,category:'fashion'})]);
  await addImport(harness.imports,USER_A,source.id,source.canonicalUrl!);
  assert.equal(await harness.service.resolveAndFanOut(source.id),1);
  assert.equal(harness.cartRepo.items.size,1);
  assert.equal((await harness.sources.listProducts(source.id))[0].image,null,'merchant-only evidence does not introduce a new product image');
});

it('auto-saves the Huber & Holly image once and retains each qualified merchant PDP with its size status', async () => {
  const blinkit = 'https://blinkit.com/prn/huber-holly-belgian-chocolate-brownie-ice-cream-tub/prid/656048';
  const exact = 'https://www.bigbasket.com/pd/10000001/huber-holly-belgian-chocolate-brownie-ice-cream/';
  const alternative = 'https://www.bigbasket.com/pd/10000002/huber-holly-belgian-chocolate-brownie-ice-cream/';
  const discovery = 'https://www.amazon.in/dp/B012345678';
  const title = 'Huber & Holly Belgian Chocolate & Brownie Ice Cream Tub';
  const page = { title, brand: 'Huber & Holly', attributes: [] };
  const listed = { title, provider: 'fixture' };
  const harness = createHarness({ search: async () => ({
    kind: 'Succeeded', provider: 'fixture', candidates: [],
    merchantEvidence: [
      { url: blinkit, pageRead: 'READ', page },
      { url: exact, pageRead: 'READ', page: { ...page, title: title + ' 500 ml' } },
      { url: alternative, pageRead: 'READ', page: { ...page, title: title + ' 1 L' } },
      { url: discovery, pageRead: 'NOT_ATTEMPTED', discovery: listed },
      { url: exact + '?utm_source=test', pageRead: 'NOT_ATTEMPTED', discovery: listed },
      { url: 'https://www.amazon.in/dp/B087654321', pageRead: 'READ', page: { ...page, title: title.replace('Belgian Chocolate & Brownie', 'Vanilla') } },
      { url: 'https://www.amazon.in/dp/B000000001', pageRead: 'READ', page: { ...page, title: title.replace('Tub', 'Stick') } },
    ],
  }) });
  const source = await harness.sources.insert({
    platform: 'youtube', externalId: 'huber-image', canonicalUrl: 'https://www.youtube.com/watch?v=huber-image',
    mediaKind: 'IMAGE', processingStatus: 'PROCESSING', pipelineVersion: 'test',
  });
  await harness.sources.replaceProducts(source.id, [candidate(source.id, {
    name: 'Belgian Chocolate & Brownie Ice Cream', externalId: 'huber', position: 1,
    brand: 'Huber & Holly', category: 'food', sources: ['OCR'], confidence: .96,
    evidence: { observation: { version: 1, productType: 'Ice cream', productLine: 'Belgian Chocolate & Brownie', attributes: [
      { attribute: 'flavour', value: 'Belgian Chocolate & Brownie', origin: 'source_text', scope: 'identity' },
      { attribute: 'product_form', value: 'tub', origin: 'observed', scope: 'descriptive' },
      { attribute: 'net_quantity', value: '500 ml', origin: 'source_text', scope: 'descriptive' },
      { attribute: 'colour', value: 'brown, cream, and dark blue', origin: 'observed', scope: 'descriptive' },
    ] } },
  })]);
  await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
  await harness.service.resolveAndFanOut(source.id);
  await harness.service.resolveAndFanOut(source.id);
  assert.equal((await harness.cart.getCart(USER_A)).itemCount, 1);
  const [saved] = harness.discoveredRepo.products.values();
  assert.ok(saved);
  assert.equal(saved.merchantUrl, exact);
  const { listStoredShoppingDestinations, discoveredShoppingSource } = await import('../../shopping/storedDestinations');
  const offers = listStoredShoppingDestinations(discoveredShoppingSource(saved), 'IN');
  assert.deepEqual(offers.map(offer => [offer.url, offer.variant?.label]), [
    [exact, '500 ml'], [blinkit, 'Check size at store'], [discovery, 'Check size at store'],
    [alternative, 'Another size · 1 L'],
  ]);
  assert.doesNotMatch(JSON.stringify(saved.metadata), /brown, cream, and dark blue/);
});

it('auto-saves a confirmed dress style with unknown colour, and excludes the wrong colour and another style', async () => {
  const urls = [1, 2, 3, 4].map(i => `https://www.amazon.in/dp/B01234567${i}`);
  const harness = createHarness({ search: async () => ({
    kind: 'Succeeded', provider: 'fixture', candidates: [],
    merchantEvidence: [
      { url: urls[0]!, pageRead: 'READ', page: { title: 'Acme Willow DR402 Linen Dress', brand: 'Acme' } },
      { url: urls[1]!, pageRead: 'READ', page: { title: 'Acme Willow DR402 Linen Dress Black', brand: 'Acme' } },
      { url: urls[2]!, pageRead: 'READ', page: { title: 'Acme Willow DR402 Linen Dress Red', brand: 'Acme' } },
      { url: urls[3]!, pageRead: 'READ', page: { title: 'Acme Willow DR403 Linen Dress Black', brand: 'Acme' } },
    ],
  }) });
  const source = await insertSource(harness.sources, 'dress-style');
  await harness.sources.replaceProducts(source.id, [candidate(source.id, {
    name: 'Willow Linen Dress', externalId: 'dress', position: 1, brand: 'Acme', model: 'DR402',
    category: 'fashion', evidence: { observation: { version: 1, productType: 'Dress', attributes: [
      { attribute: 'colour', value: 'black', origin: 'observed', scope: 'identity' },
    ] } },
  })]);
  await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
  await harness.service.resolveAndFanOut(source.id);
  assert.equal((await harness.cart.getCart(USER_A)).itemCount, 1);
  const [saved] = harness.discoveredRepo.products.values();
  assert.ok(saved);
  const { listStoredShoppingDestinations, discoveredShoppingSource } = await import('../../shopping/storedDestinations');
  assert.deepEqual(listStoredShoppingDestinations(discoveredShoppingSource(saved), 'IN')
    .map(offer => [offer.url, offer.variant?.label]), [[urls[1], 'black'], [urls[0], 'Check colour at store']]);
});

const categoryFixtures = [
  {
    category: 'electronics', productType: 'Router', name: 'Orbital Mesh Router', brand: 'Northstar', model: 'MR420',
    attributes: [{ attribute: 'pack_count', value: '2' }],
    exactSuffix: '2-pack', alternateSuffix: '3-pack', matchingLabel: '2', checkLabel: 'Check pack at store',
    alternateLabel: 'Another pack · 3', wrongTitle: 'Northstar Orbital MR421 Mesh Router 2-pack', wrongModel: 'MR421',
    gtin: '0123456789012', wrongProperties: { gtin: '0123456789050' },
  },
  {
    category: 'beauty', productType: 'Face serum', name: 'Radiance Vitamin C Face Serum', brand: 'Northstar', model: null,
    attributes: [{ attribute: 'net_quantity', value: '30 ml' }],
    exactSuffix: '30 ml', alternateSuffix: '50 ml', matchingLabel: '30 ml', checkLabel: 'Check size at store',
    alternateLabel: 'Another size · 50 ml', wrongTitle: 'Northstar Radiance Retinol Face Serum 30 ml', wrongModel: null,
    wrongProperties: {},
  },
  {
    category: 'food', productType: 'Crackers', name: 'Rosemary Sea Salt Crackers', brand: 'Northstar', model: null,
    attributes: [{ attribute: 'net_quantity', value: '200 g' }, { attribute: 'flavour', value: 'Rosemary Sea Salt' }],
    exactSuffix: '200 g', alternateSuffix: '400 g', matchingLabel: '200 g', checkLabel: 'Check size at store',
    alternateLabel: 'Another size · 400 g', wrongTitle: 'Northstar Rosemary Sea Salt Crackers 200 g', wrongModel: null,
    wrongProperties: { flavor: 'Cheddar' },
  },
  {
    category: 'electronics', productType: 'Tablet', name: 'Orbit Tablet', brand: 'Northstar', model: 'OT420',
    attributes: [{ attribute: 'storage', value: '128 GB' }, { attribute: 'pack_count', value: '1' }],
    exactSuffix: '8 GB RAM 128GB Storage 1-pack', alternateSuffix: '128 GB 2-pack', matchingLabel: '1',
    checkLabel: 'Check pack at store', alternateLabel: 'Another pack · 2',
    wrongTitle: 'Northstar Orbit Tablet OT420 8 GB RAM + 64 GB Storage 1-pack', wrongModel: 'OT420',
  },
  {
    category: 'beauty', productType: 'Face serum', name: 'Radiance Retinol Face Serum', brand: 'Northstar', model: 'RF420',
    attributes: [{ attribute: 'concentration', value: '0.3%' }, { attribute: 'net_quantity', value: '30 ml' }],
    exactSuffix: '0.30% 30 ml', alternateSuffix: '0.3% 50 ml', matchingLabel: '30 ml',
    checkLabel: 'Check size at store', alternateLabel: 'Another size · 50 ml',
    wrongTitle: 'Northstar Radiance Retinol Face Serum RF420 1% 30 ml', wrongModel: 'RF420',
  },
  {
    category: 'home', productType: 'Cookware', name: 'Summit Frying Pan', observedName: 'Summit Frying Pan 28 cm', brand: 'Northstar', model: 'FP420',
    attributes: [{ attribute: 'size', value: '28 cm' }, { attribute: 'material', value: 'Stainless Steel' }],
    exactSuffix: 'Stainless Steel 280mm', alternateSuffix: 'Stainless Steel 24cm', matchingLabel: '280 mm',
    checkLabel: 'Check size at store', alternateLabel: 'Another size · 24 cm',
    wrongTitle: 'Northstar Summit FP420 Aluminium Frying Pan with Stainless Steel Handle', wrongModel: 'FP420',
    wrongProperties: { size: '28 cm' },
  },
];

for (const fixture of categoryFixtures) {
  const title = [fixture.brand, fixture.name, fixture.model].filter(Boolean).join(' ');
  const merchantPage = (id: number, name: string, model: string | null, properties: Record<string, unknown> = {}) => {
    const url = `https://www.amazon.in/dp/B02345678${id}`;
    const jsonLd = { '@type': 'Product', url, name, model, brand: { name: fixture.brand }, gtin: fixture.gtin, ...properties };
    const facts = readMerchantPageEvidence(`<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`, url);
    assert.equal(facts.hasProductJsonLd, true);
    return { url, pageRead: 'READ' as const, page: { ...facts, title: facts.name } };
  };
  const exact = merchantPage(1, `${title} ${fixture.exactSuffix}`, fixture.model);
  const unknown = merchantPage(2, title, fixture.model);
  const alternative = merchantPage(3, `${title} ${fixture.alternateSuffix}`, fixture.model);
  const wrong = merchantPage(4, fixture.wrongTitle, fixture.wrongModel, fixture.wrongProperties);
  const wrongIdentifier = fixture.gtin
    ? merchantPage(5, `${title} ${fixture.exactSuffix}`, fixture.model, fixture.wrongProperties)
    : null;

  async function resolveImage(merchantEvidence: Array<typeof exact>) {
    const harness = createHarness({ search: async () => ({ kind: 'Succeeded', provider: 'fixture', candidates: [], merchantEvidence }) });
    const source = await harness.sources.insert({
      platform: 'youtube', externalId: fixture.name,
      canonicalUrl: `https://www.youtube.com/watch?v=${fixture.category}`,
      mediaKind: 'IMAGE', processingStatus: 'PROCESSING', pipelineVersion: 'test',
    });
    harness.sources.sources.set(source.id, { ...source, ownerId: USER_A });
    await harness.sources.replaceProducts(source.id, [candidate(source.id, {
      name: fixture.observedName ?? fixture.name, externalId: fixture.name, position: 1,
      brand: fixture.brand, model: fixture.model, category: fixture.category, sources: ['OCR'],
      evidence: { observation: {
        version: 1, visibleName: fixture.name, productType: fixture.productType,
        identifiers: fixture.gtin ? [{ scheme: 'gtin', value: fixture.gtin }] : [],
        attributes: fixture.attributes.map(attribute => ({ ...attribute, origin: 'source_text' })),
      } },
    })]);
    await addImport(harness.imports, USER_A, source.id, source.canonicalUrl!);
    await harness.service.resolveAndFanOut(source.id);
    return harness;
  }

  it(`${fixture.name} auto-saves with a size or pack still unknown and projects all qualifying offers`, async () => {
    const sparse = await resolveImage([unknown, wrong]);
    assert.equal((await sparse.cart.getCart(USER_A)).itemCount, 1);
    const [sparseProduct] = sparse.discoveredRepo.products.values();
    assert.ok(sparseProduct);
    const sparseOffers = listStoredShoppingDestinations(discoveredShoppingSource(sparseProduct), 'IN');
    assert.deepEqual(sparseOffers.map(offer => [offer.url, offer.variant?.label]), [[unknown.url, fixture.checkLabel]]);
    const [listing] = projectPageOffers(sparseOffers, 'listing');
    assert.equal(listing?.action, 'listing');
    assert.equal(listing?.price, null);
    assert.equal(listing?.availability, null);

    const mixed = await resolveImage([wrong, alternative, unknown, exact, ...(wrongIdentifier ? [wrongIdentifier] : [])]);
    assert.equal((await mixed.cart.getCart(USER_A)).itemCount, 1);
    const [mixedProduct] = mixed.discoveredRepo.products.values();
    assert.ok(mixedProduct);
    const offers = listStoredShoppingDestinations(discoveredShoppingSource(mixedProduct), 'IN');
    assert.deepEqual(offers.map(offer => [offer.url, offer.variant?.label]), [
      [exact.url, fixture.matchingLabel], [unknown.url, fixture.checkLabel], [alternative.url, fixture.alternateLabel],
    ]);
    assert.deepEqual(projectPageOffers(offers, 'listing').map(offer => offer.variant?.status), ['matching', 'unconfirmed', 'alternative']);
  });

  it(`${fixture.name} does not auto-save when the only merchant variant contradicts identity`, async () => {
    assertNoStashRows(await resolveImage([wrong]));
    if (wrongIdentifier) assertNoStashRows(await resolveImage([wrongIdentifier]));
  });
}

type ReplayPage = { url: string; title: string; page?: string; pageBrand?: string; weight?: string; flavour?: string };
type FindReplay = {
  id: string; brand: string | null; name: string; model?: string; type: string;
  ocr: string[]; visual?: DetectedObject['attributes']; size?: string; storage?: string;
  visibleName?: string; flavour?: string; catalogMatch?: boolean; search?: boolean; form?: string; confidence?: number; noObservation?: boolean; listingUrls?: string[]; targetedVariant?: boolean;
  primary: ReplayPage[]; targeted?: ReplayPage[];
  saved: number; offers: string[]; variantLabels?: string[]; listingCount?: number; country?: string;
};
const replayPage = (merchant: string, title: string, page = title): ReplayPage =>
  ({ url: `https://${merchant}`, title, page });
const nonOffers = ['reviews.net', 'buyingguides.net', 'news.net'].map(host =>
  replayPage(`${host}/collections/reviews`, 'Buying guide'));

const findHoldout: FindReplay[] = [
  { id: 'split-ocr', brand: 'Juniper Forge', name: 'Juniper Forge Alpine Pour Over Kettle',
    type: 'Kettle', ocr: ['Alpine Pour', 'Juniper Forge', 'Over Kettle'],
    primary: [replayPage('juniperforge.com/products/alpine-kettle', 'Juniper Forge Alpine Pour Over Kettle')],
    saved: 1, offers: ['https://juniperforge.com/products/alpine-kettle'] },
  { id: 'literal-model', brand: 'Kepler Sound', name: 'Kepler Sound AX705 Amplifier', model: 'AX705',
    type: 'Amplifier', ocr: [], visual: { brandText: 'Kepler Sound', visibleIdentifier: 'AX705' },
    primary: [replayPage('audiocorner.example/products/ax705', 'Kepler Sound AX705 Amplifier')],
    saved: 1, offers: ['https://audiocorner.example/products/ax705'] },
  { id: 'weak-initial-results', brand: 'Palm Current', name: 'Palm Current Drift Hair Serum', type: 'Hair Serum',
    ocr: ['Palm Current Drift Hair Serum'], primary: nonOffers,
    targeted: [replayPage('palmcurrent.com/products/drift-hair-serum', 'Palm Current Drift Hair Serum')],
    saved: 1, offers: ['https://palmcurrent.com/products/drift-hair-serum'] },
  { id: 'unavailable-initial-pages', brand: 'Cinder Loom', name: 'Cinder Loom Caraway Table Runner', type: 'Table Runner',
    ocr: ['Cinder Loom Caraway Table Runner'], primary: ['clothshop.example', 'familyshop.example', 'marketnest.example']
      .map(host => ({ url: `https://${host}/products/caraway-table-runner`, title: 'Cinder Loom Caraway Table Runner' })),
    targeted: [replayPage('cinderloom.com/products/caraway-table-runner', 'Cinder Loom Caraway Table Runner')],
    saved: 1, offers: ['https://cinderloom.com/products/caraway-table-runner'] },
  { id: 'listing-without-anchor', brand: 'Morrow Orchard', name: 'Morrow Orchard Amber Fig Jam', type: 'Jam',
    ocr: ['Morrow Orchard Amber Fig Jam'], primary: [{ url: 'https://www.amazon.in/dp/B091234567', title: 'Morrow Orchard Amber Fig Jam' }],
    saved: 0, offers: [], listingCount: 1 },
  { id: 'wrong-storage', brand: 'Peregrine Devices', name: 'Peregrine Devices Strata Tablet', model: 'ST582',
    type: 'Tablet', ocr: ['Peregrine Devices Strata Tablet ST582'], storage: '128 GB',
    primary: [replayPage('officesupply.example/products/st582', 'Peregrine Devices Strata Tablet ST582 64 GB Storage')],
    saved: 0, offers: [] },
  { id: 'alternate-size', brand: 'Bridge Meadow', name: 'Bridge Meadow Linden Face Wash', type: 'Face Wash',
    ocr: ['Bridge Meadow Linden Face Wash'], size: '200 ml',
    primary: [
      replayPage('bridgemeadow.com/products/linden-face-wash', 'Bridge Meadow Linden Face Wash 200 ml'),
      replayPage('carestore.example/products/linden-face-wash', 'Bridge Meadow Linden Face Wash 100 ml'),
      replayPage('marketgrove.example/products/linden-face-wash', 'Bridge Meadow Linden Face Wash'),
    ],
    saved: 1, offers: ['https://bridgemeadow.com/products/linden-face-wash','https://carestore.example/products/linden-face-wash','https://marketgrove.example/products/linden-face-wash'] },
  { id: 'unbranded-lookalike', brand: null, name: 'Patterned Ceramic Vase', type: 'Vase',
    ocr: [], visual: { productType: 'Vase', colour: 'blue' },
    primary: [replayPage('homesupply.example/products/patterned-ceramic-vase', 'Patterned Ceramic Vase')],
    saved: 0, offers: [] },
];

// Public retailer URLs and product names; search responses and page markup are replay fixtures.
const retailerReplay: FindReplay[] = [
  { id: 'retailer-rei', brand: 'NEMO', name: 'NEMO Switchback Sleeping Pad', type: 'Outdoors',
    country: 'US', ocr: ['Switchback', 'NEMO', 'Sleeping Pad'],
    primary: [replayPage('www.rei.com/product/141846/nemo-switchback-sleeping-pad', 'NEMO Switchback Sleeping Pad')],
    saved: 1, offers: ['https://www.rei.com/product/141846/nemo-switchback-sleeping-pad'] },
  { id: 'retailer-bh', brand: 'Zoom', name: 'Zoom H1essential Portable Audio Recorder', model: 'H1essential',
    type: 'Electronics', country: 'US', ocr: [], visual: { brandText: 'Zoom', visibleIdentifier: 'H1essential' },
    primary: [replayPage('www.bhphotovideo.com/c/product/1805574-REG/zoom_h1essential_32_bit_float.html',
      'Zoom H1essential 2-Track 32-Bit Float Portable Audio Recorder (Black)')],
    saved: 1, offers: ['https://www.bhphotovideo.com/c/product/1805574-REG/zoom_h1essential_32_bit_float.html'] },
  { id: 'retailer-ulta', brand: 'Naturium', name: 'Naturium Niacinamide Serum 12% Plus Zinc 2%', type: 'Beauty',
    country: 'US', ocr: ['Naturium', 'Niacinamide Serum 12% Plus Zinc 2%'],
    primary: [replayPage('www.ulta.com/p/niacinamide-serum-12-plus-zinc-2-pimprod2045637', 'Naturium Niacinamide Serum 12% Plus Zinc 2%')],
    saved: 1, offers: ['https://www.ulta.com/p/niacinamide-serum-12-plus-zinc-2-pimprod2045637'] },
  { id: 'retailer-target', brand: 'Bonne Maman', name: 'Bonne Maman Wild Blueberry Preserves', type: 'Food',
    country: 'US', ocr: ['Bonne Maman', 'Wild Blueberry Preserves'],
    primary: [replayPage('www.target.com/p/-/A-13022487', 'Bonne Maman Wild Blueberry Preserves')],
    saved: 1, offers: ['https://www.target.com/p/-/A-13022487'] },
  { id: 'retailer-everlane', brand: 'Everlane', name: 'Everlane The Way-High Jean 2.0', type: 'Fashion',
    country: 'US', ocr: ['Everlane', 'The Way-High Jean 2.0'],
    primary: [replayPage('www.everlane.com/products/womens-way-high-jean-2-dark-indigo', 'Everlane The Way-High Jean 2.0 Dark Indigo')],
    saved: 1, offers: ['https://www.everlane.com/products/womens-way-high-jean-2-dark-indigo'] },
];

const ozivaName = 'Plant Protein + Quinoa';
const ozivaOfficial: ReplayPage = {
  url: 'https://www.oziva.in/products/oziva-organic-plant-protein-for-everyday-fitness-lactose-free-cholesterol-free-soy-free-sugar-free?variant=20075624464443',
  title: 'OZiva Plant Protein + Quinoa', page: ozivaName, pageBrand: 'OZiva',
  weight: '500 g', flavour: 'Unflavored',
};
const ozivaRetailer: ReplayPage = {
  ...replayPage('www.1mg.com/otc/oziva-organic-plant-protein-from-organic-pea-brown-rice-quinoa-for-everyday-fitness-powder-unflavoured-otc1129305',
    'Oziva Organic Plant Protein from Organic Pea, Brown Rice & Quinoa for Everyday Fitness Powder Unflavoured'),
  weight: '1 kg',
};
const groundedNameReplay: FindReplay[] = [
  // Recreated OCR from the observed product facts. Raw OCR is redacted in Render.
  { id: 'grounded-name-oziva', brand: 'OZiva', name: 'OZiva Plant Protein + Quinoa',
    visibleName: ozivaName, type: 'plant protein powder', form: 'powder', ocr: [ozivaName, 'UNFLAVOURED', '500 g'],
    size: '500 g', flavour: 'UNFLAVOURED', country: 'IN', search: true,
    primary: [ozivaOfficial, ozivaRetailer],
    saved: 1, offers: [ozivaOfficial.url, ozivaRetailer.url], variantLabels: ['500 g', 'Another size · 1 kg'] },
  { id: 'grounded-name-package', brand: 'Ridge Lantern', name: 'Ridge Lantern Daybreak Camping Stove R101',
    model: 'R101', confidence: .78, visibleName: 'Daybreak Camping Stove', type: 'Camping Stove', ocr: ['Daybreak Camping Stove'],
    search: true, primary: [replayPage('trailoutfitter.example/products/daybreak-stove', 'Ridge Lantern Daybreak Camping Stove')],
    saved: 1, offers: ['https://trailoutfitter.example/products/daybreak-stove'] },
  { id: 'grounded-name-wrong-brand', brand: 'Pine Harbor', name: 'Pine Harbor Dune Hand Wash',
    visibleName: 'Dune Hand Wash', type: 'Hand Wash', ocr: ['Dune Hand Wash'], search: true,
    primary: [replayPage('soapoutlet.example/products/dune-hand-wash', 'Pine Harbor Dune Hand Wash', 'Another Coast Dune Hand Wash')],
    saved: 0, offers: [] },
  { id: 'grounded-name-index-only', brand: 'Marble Reed', name: 'Marble Reed Alder Cookie Tin',
    visibleName: 'Alder Cookie Tin', model:'AX705', type: 'Cookie Tin', ocr: ['Alder Cookie Tin'], search: true, catalogMatch: true,
    primary: [{ url: 'https://www.amazon.in/dp/B091234567', title: 'Marble Reed Alder Cookie Tin' }],
    saved: 0, offers: [], listingCount: 1 },
  { id: 'grounded-name-generic', brand: 'Maple Circuit', name: 'Maple Circuit Wireless Headphones',
    visibleName: 'Wireless Headphones', type: 'Wireless Headphones', ocr: ['Wireless Headphones'], search: false,
    primary: [replayPage('audiooutlet.example/products/wireless-headphones', 'Maple Circuit Wireless Headphones')],
    saved: 0, offers: [] },
];

const visualReplay: FindReplay[] = [
  { id: 'visual-exact-size-recovery', brand: 'Pearl Anvil', name: 'Pearl Anvil Ember Body Wash', type: 'Body Wash',
    size: '200 ml', ocr: [], visual: { brandText: 'Pearl Anvil' }, targetedVariant: true,
    primary: [
      replayPage('pearlanvil.com/products/ember-wash?size=100&srsltid=first', 'Pearl Anvil Ember Body Wash 100 ml'),
      replayPage('pearlanvil.com/products/ember-wash?size=100&srsltid=duplicate', 'Pearl Anvil Ember Body Wash 100 ml'),
      replayPage('healthsupply.example/products/ember-wash', 'Pearl Anvil Ember Body Wash 500 ml'),
    ],
    targeted: [replayPage('pearlanvil.com/products/ember-wash?size=200', 'Pearl Anvil Ember Body Wash 200 ml')],
    saved: 1, offers: ['https://pearlanvil.com/products/ember-wash?size=100',
      'https://healthsupply.example/products/ember-wash', 'https://pearlanvil.com/products/ember-wash?size=200'],
    variantLabels: ['200 ml', 'Another size · 100 ml', 'Another size · 500 ml'] },
  { id: 'visual-brand-confirmed', brand: 'Lark & Elm', name: 'Lark & Elm Bracken Hand Loom', type: 'Hand Loom',
    ocr: [], visual: { brandText: 'Lark & Elm' }, noObservation: true,
    primary: [replayPage('craftsupply.example/products/bracken-hand-loom', 'Lark & Elm Bracken Hand Loom')],
    saved: 1, offers: ['https://craftsupply.example/products/bracken-hand-loom'] },
  { id: 'visual-listing-only', brand: 'River Crest', name: 'River Crest Moss Linen Throw', type: 'Throw',
    ocr: [], visual: { material: 'linen' }, noObservation: true,
    primary: [replayPage('linenshop.example/products/moss-throw', 'River Crest Moss Linen Throw')],
    saved: 0, offers: [], listingUrls: ['https://linenshop.example/products/moss-throw'] },
  { id: 'visual-merchant-conflict', brand: 'Oriel Coast', name: 'Oriel Coast Fable Garden Shears', type: 'Garden Shears',
    ocr: [], visual: { brandText: 'Oriel Coast' }, noObservation: true,
    primary: [replayPage('gardenstore.example/products/fable-shears', 'Oriel Coast Fable Garden Shears', 'Marsh Guild Fable Garden Shears')],
    saved: 0, offers: [], listingUrls: [] },
];

for (const fixture of [...findHoldout, ...retailerReplay, ...groundedNameReplay, ...visualReplay]) {
  it(`Find replay ${fixture.id}`, async () => {
    const calls = { search: 0, pages: 0, vision: 0, reasoner: 0 };
    const queries: string[] = [];
    const search = new SerperSearchProvider('fixture-key', undefined, undefined, undefined, async (_url, request) => {
      calls.search++;
      const { q: query, gl } = JSON.parse(String(request?.body)) as { q: string; gl?: string };
      queries.push(query);
      if (fixture.country) assert.equal(gl, fixture.country.toLowerCase());
      const targeted = /\b(?:site:|official\b)/i.test(query) || (fixture.targetedVariant && /\b200 ml\b/i.test(query));
      const entries = targeted ? fixture.targeted ?? [] : fixture.primary;
      return Response.json({ organic: entries.map((entry, index) => ({
        title: entry.title, link: entry.url, position: index + 1,
      })) });
    });
    const strategy = new TavilyEnrichedPdpSearchStrategy(search, new MerchantEnrichmentService({
      name: 'replay',
      async extract({ merchantUrl }) {
        calls.pages++;
        const entry = [...fixture.primary, ...fixture.targeted ?? []].find(page => canonicalizeProductUrl(page.url) === merchantUrl);
        if (!entry?.page) return null;
        const facts = readMerchantPageEvidence(`<script type="application/ld+json">${JSON.stringify({
          '@type': 'Product', name: entry.page,
          brand: entry.pageBrand,
          weight: entry.weight,
          flavour: entry.flavour,
        })}</script>`, merchantUrl);
        return { title: entry.page, merchantUrl, identitySource: 'merchant_html', pageRead: 'READ', pageEvidence: facts };
      },
    }), fixture.id, fixture.id);
    const harness = createHarness({
      strategy, commerceCountry: fixture.country,
      ...(fixture.catalogMatch ? { catalogFixture: catalogProduct({
        id: '550e8400-e29b-41d4-a716-446655440208', name: fixture.name,
        normalizedName: fixture.name.toLowerCase(), brand: fixture.brand, merchantUrl: fixture.primary[0]?.url,
        verificationStatus: 'VERIFIED',
      }) } : {}),
    });
    const source = await harness.sources.insert({
      platform: 'image', externalId: fixture.id, canonicalUrl: null, mediaKind: 'IMAGE',
      processingStatus: 'PROCESSING', pipelineVersion: 'replay',
    });
    const mediaId = '550e8400-e29b-41d4-a716-446655440001';
    const owned = { ...source, ownerId: USER_A, privateMediaId: mediaId };
    harness.sources.sources.set(source.id, owned);
    const record = await addImport(harness.imports, USER_A, source.id, 'https://source.example/replay');
    const bytes = Buffer.from('replay-still');
    const images = { store: { command: async () => ({
      state: 'accepted', source_id: source.id, import_id: record.id, normalized_digest: imageDigest(bytes),
    }) }, media: async () => bytes } as unknown as PrivateImageService;
    const product = {
      name: fixture.name, brand: fixture.brand, model: fixture.model ?? null, category: fixture.type,
      confidence: fixture.confidence ?? .97, sources: ['VISION'], evidence: fixture.noObservation ? {} : { observation: {
        version: 1, productType: fixture.type, visibleName: fixture.visibleName, attributes: [
          ...(fixture.flavour ? [{ attribute: 'flavour', value: fixture.flavour, origin: 'source_text' }] : []),
          ...(fixture.form ? [{ attribute: 'product_form', value: fixture.form, origin: 'observed' }] : []),
          ...(fixture.size ? [{ attribute: 'net_quantity', value: fixture.size, origin: 'source_text' }] : []),
          ...(fixture.storage ? [{ attribute: 'storage', value: fixture.storage, origin: 'source_text' }] : []),
        ],
      } },
    } as ProductCandidate;
    const adapter = createImageExtractionAdapter(null as unknown as SupabaseClient, {
      images,
      media: { name: 'replay', async analyze() {
        calls.vision++;
        return {
          ocr: fixture.ocr.length ? [{ text: fixture.ocr.join('\n'), confidence: .99, frameIndex: 0, timestampMs: 0 }] : [],
          objects: fixture.visual ? [{ label: fixture.type, attributes: fixture.visual, confidence: .98, frameIndex: 0, timestampMs: 0 }] : [],
          logos: [], scene: { label: '', confidence: 0 }, activities: [], frames: [], providerMeta: {},
        };
      } },
      reasoner: { name: 'replay', async reason() {
        calls.reasoner++;
        return { products: [product], meta: { provider: 'replay', durationMs: 0 } };
      } },
    });
    const start = performance.now();
    const extracted = await adapter.extract({ contentSource: owned, traceId: fixture.id });
    await harness.sources.replaceProducts(source.id, mapExtractedProducts({
      contentSourceId: source.id, products: extracted.products, extractionMethod: 'ai_extract', processorVersion: 'replay',
    }));
    await harness.service.resolveAndFanOut(source.id, record.id);
    const [savedProduct] = harness.discoveredRepo.products.values();
    const [hypothesis] = await harness.sources.listProducts(source.id);
    const saved = (await harness.cart.getCart(USER_A)).itemCount;
    const offers = savedProduct ? listStoredShoppingDestinations(discoveredShoppingSource(savedProduct), fixture.country ?? 'IN') : [];
    const actions=harness.sources.offerDecisions.get(hypothesis!.id+'-'+(fixture.country ?? 'IN'))?.actions ?? [];
    const listings=actions.length;
    console.log('FIND_REPLAY', JSON.stringify({ id: fixture.id, saved, offers: offers.map(offer => offer.url), listings,
      calls, elapsedMs: Math.round(performance.now() - start) }));
    assert.equal(saved, fixture.saved);
    assert.deepEqual(offers.map(offer => offer.url).sort(), [...fixture.offers].sort());
    if (fixture.listingCount !== undefined) assert.equal(listings, fixture.listingCount);
    if (fixture.listingUrls) {
      assert.ok(calls.search > 0);
      assert.deepEqual(actions.map(action => action.url), fixture.listingUrls);
    }
    if (fixture.variantLabels) assert.deepEqual(offers.map(offer => offer.variant?.label), fixture.variantLabels);
    assert.ok(calls.search <= 3 && calls.pages <= 3);
    assert.equal(calls.vision, 1);
    assert.equal(calls.reasoner, 1);
    if (fixture.id === 'unbranded-lookalike' || fixture.search === false) assert.equal(calls.search, 0);
    if (fixture.search) {
      assert.ok(calls.search > 0);
      const primary = queries[0]?.toLowerCase() ?? '';
      assert.ok(primary.includes(fixture.brand!.toLowerCase()));
      for (const token of fixture.visibleName!.toLowerCase().match(/[a-z]+/g) ?? []) {
        assert.ok(primary.includes(token), `Expected grounded query token ${token}`);
      }
      if (fixture.model) assert.ok(queries.every(query => !query.includes(fixture.model!)));
    }
    if (fixture.id === 'alternate-size') {
      assert.deepEqual(offers.map(offer => offer.variant?.label), ['200 ml', 'Check size at store', 'Another size · 100 ml']);
    }
    if (fixture.saved) {
      const beforeRetry = { ...calls };
      await harness.service.resolveAndFanOut(source.id, record.id);
      assert.equal((await harness.cart.getCart(USER_A)).itemCount, 1);
      assert.deepEqual(calls, beforeRetry);
    }
    if(fixture.id==='grounded-name-index-only') {
      const receipt=harness.sources.offerDecisions.get(hypothesis!.id+'-IN')!;
      assert.equal(receipt.expectation.model,null);
      assert.equal(receipt.actions[0]?.url,fixture.primary[0]?.url);
      if(process.env.FIND_TEST_PG_SOCKET) await verifyMerchantTap(hypothesis!.id,receipt);
    }
    if(process.env.FIND_TEST_PG_SOCKET && fixture.id==='grounded-name-oziva') {
      assert.deepEqual(actions.map(a=>a.url).sort(),[ozivaOfficial.url,ozivaRetailer.url].sort());
      await verifyMerchantTap(hypothesis!.id,harness.sources.offerDecisions.get(hypothesis!.id+'-IN')!);
      const video=await insertSource(harness.sources,'merchant-tap-video');
      const importRow=await addImport(harness.imports,USER_A,video.id,'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      const adapter=createVideoExtractionAdapter({} as SupabaseClient,input=>runProgressiveExtract(input,{
        readCache:async()=>null,writeCache:async()=>'fixture',
        context:async()=>({title:fixture.name,creator:'fixture',description:fixture.name,
          descriptionSource:'fixture',transcript:fixture.name,thumbnailUrl:null}),
        reasoner:{name:'fixture',reason:async()=>({products:[{...product,sources:['TRANSCRIPT']}],meta:{provider:'fixture',durationMs:0}})},
      }));
      const extracted=await adapter.extract({contentSource:video,traceId:'video-tap'});
      await harness.sources.replaceProducts(video.id,mapExtractedProducts({contentSourceId:video.id,products:extracted.products,
        processorVersion:'replay',extractionMethod:'ai_extract'}));
      await harness.service.resolveAndFanOut(video.id,importRow.id);
      const [observed]=await harness.sources.listProducts(video.id);
      const decision=harness.sources.offerDecisions.get(observed!.id+'-IN')!;
      assert.ok(decision.actions.some(a=>a.url===ozivaOfficial.url));
      await verifyMerchantTap(observed!.id,decision);
    }

  });
}

it('retries a transient merchant failure from the stored observation',async()=>{
  const title='North Tarn Ember Fleece Jacket',url='https://northtarn.com/products/ember-fleece';
  let available=false;
  const harness=createHarness({commerceCountry:'US',search:async()=>available
    ? {kind:'Succeeded',provider:'fixture',candidates:[],merchantEvidence:[{url,pageRead:'READ',page:{title,brand:'North Tarn'}}]}
    : {kind:'Failed',provider:'fixture',errorKind:'timeout',message:'fixture deadline'}});
  const source=await insertSource(harness.sources,'offer-only-retry');
  const row=await addImport(harness.imports,USER_A,source.id,source.canonicalUrl!);
  const [item]=await harness.sources.replaceProducts(source.id,[candidate(source.id,{
    position:1,externalId:'ember',name:title,brand:'North Tarn',category:'fashion',model:null,
    evidence:{observation:{version:1,visibleName:title}},sources:['METADATA'],
  })]);
  const key=item!.id+'-US';
  await harness.service.resolveAndFanOut(source.id,row.id);
  assert.equal(harness.sources.offerDecisions.get(key)?.status,'pending');
  available=true;
  await harness.service.retryOffers(source.id,item!.id,'US','fixture-lease');
  const decision=harness.sources.offerDecisions.get(key);
  assert.equal(decision?.status,'ready');
  assert.deepEqual(decision?.actions.map(a=>a.url),[url]);
});

it('recovers a single labelled package from stored evidence and verifies the exact pack on retry', async () => {
  const brand = "Haldiram's", name = brand + ' Bhujia Sev';
  const path = 'https://grocer.in/products/haldiram-bhujia-sev-';
  let available = false;
  const harness = createHarness({commerceCountry: 'IN', search: async () => available
    ? {kind: 'Succeeded', provider: 'fixture', candidates: [], merchantEvidence: [
        {url: path + 'smaller', pageRead: 'READ', page: {title: name + ' 200 g', brand}},
        {url: path + 'other', pageRead: 'READ', page: {title: brand + ' Aloo Sev 600 g', brand}},
        {url: path + 'snippet', pageRead: 'UNAVAILABLE', discovery: {title: name + ' 600 g', provider: 'fixture'}},
        {url: path + 'exact', pageRead: 'READ', page: {title: name + ' 600 g', brand}},
      ]}
    : {kind: 'Failed', provider: 'fixture', errorKind: 'timeout', message: 'fixture deadline'}});
  const source = await harness.sources.insert({platform: 'image', externalId: 'labelled-package', canonicalUrl: null,
    mediaKind: 'IMAGE', processingStatus: 'PROCESSING', pipelineVersion: 'test'});
  const row = await addImport(harness.imports, USER_A, source.id, 'https://source.example/package');
  const observation = {version: 1, productType: 'extruded fried Indian snack', subcategory: 'bhujia sev',
    attributes: [{attribute: 'net_quantity', origin: 'source_text', value: '600 g'},
      {attribute: 'product_form', origin: 'observed', value: 'packaged snack'}]};
  const product = candidate(source.id, {position: 0, externalId: 'package', name, brand, category: 'food',
    sources: ['VISION'], evidence: {logoHits: [brand], observation}});
  const [item] = await harness.sources.replaceProducts(source.id, [product]);
  const key = item!.id + '-IN';
  await harness.service.resolveAndFanOut(source.id, row.id);
  assert.equal(harness.sources.offerDecisions.get(key)?.status, 'pending');
  available = true;
  await harness.service.retryOffers(source.id, item!.id, 'IN', 'fixture-lease');
  assert.deepEqual(harness.sources.offerDecisions.get(key)?.actions.map(a => a.url), [path + 'exact'], JSON.stringify(harness.sources.offerDecisions.get(key)));
  assert.equal(harness.cartRepo.items.size, 0);
  assert.equal(harness.discoveredRepo.products.size, 0);
});

it('keeps ambiguous or ungrounded package observations out of merchant search', async () => {
  const brand = "Haldiram's", name = brand + ' Bhujia Sev';
  for (const [logo, origin, productsInImage] of [
    ['Another brand', 'source_text', 1], [brand, 'observed', 1], [brand, 'source_text', 2],
  ] as const) {
    const harness = createHarness({commerceCountry: 'IN'});
    const source = await harness.sources.insert({platform: 'image', externalId: 'package', canonicalUrl: null,
      mediaKind: 'IMAGE', processingStatus: 'PROCESSING', pipelineVersion: 'test'});
    const row = await addImport(harness.imports, USER_A, source.id, 'https://source.example/package');
    const products = Array.from({length: productsInImage}, (_, position) => candidate(source.id, {
      position, externalId: String(position), brand, name, category: 'food', sources: ['VISION'],
      evidence: {logoHits: [logo], observation: {version: 1, subcategory: 'Bhujia Sev',
        attributes: [{attribute: 'net_quantity', origin, value: '600 g'}]}},
    }));
    await harness.sources.replaceProducts(source.id, products);
    await harness.service.resolveAndFanOut(source.id, row.id);
    assert.equal(harness.searched(), 0);
    assertNoStashRows(harness);
  }
});
