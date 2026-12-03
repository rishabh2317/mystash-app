import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LocalEmbeddingProvider } from './embeddings/LocalEmbeddingProvider';
import { InMemorySearchIndex } from './index/InMemorySearchIndex';
import { SearchService } from './SearchService';
import { SearchTelemetryStore } from './telemetry';
import { readSearchEntityType } from './domain/types';

describe('SearchService V1', () => {
  it('accepts only the three named result types at the HTTP boundary', () => {
    assert.equal(readSearchEntityType(undefined), undefined);
    for (const value of ['collection', 'creator', 'product']) assert.equal(readSearchEntityType(value), value);
    for (const value of ['all', 'video', '', ['product'], { type: 'product' }]) assert.equal(readSearchEntityType(value), null);
  });
  async function seeded() {
    const index = new InMemorySearchIndex();
    const embeddings = new LocalEmbeddingProvider(64);
    const telemetry = new SearchTelemetryStore();
    const svc = new SearchService(index, embeddings, telemetry);

    await svc.indexCollection({
      collectionId: 'col-beach',
      slug: 'beach-outfits',
      searchTitle: 'Beach outfits for summer',
      searchText: 'linen looks vacation packing list',
      searchKeywords: ['beach', 'outfits', 'summer'],
      searchBrands: [],
      searchCategories: ['fashion'],
      searchEligible: true,
      contentRevision: 1,
      creator: {
        creatorId: 'creator-1',
        displayName: 'Tech Hints',
        username: 'techhints',
        avatarRef: null,
      },
      primaryMediaRef: 'media-1',
      productTagCount: 3,
      publishedAt: new Date().toISOString(),
      qualityScore: 0.8,
      viewsCount: 100,
      savesCount: 20,
      sharesCount: 2,
      productClicksCount: 5,
      creatorAuthority: 40,
    });

    await svc.indexCollection({
      collectionId: 'col-gadgets',
      slug: 'travel-gadgets',
      searchTitle: 'Best travel gadgets',
      searchText: 'packing tech for ladakh trips',
      searchKeywords: ['travel', 'gadgets'],
      searchEligible: true,
      contentRevision: 1,
      creator: {
        creatorId: 'creator-2',
        displayName: 'Pack Pro',
        username: 'packpro',
        avatarRef: null,
      },
      primaryMediaRef: 'media-2',
      productTagCount: 5,
      publishedAt: new Date().toISOString(),
      qualityScore: 0.7,
      viewsCount: 50,
      savesCount: 10,
    });

    await svc.indexCreator({
      userId: 'creator-1',
      username: 'techhints',
      displayName: 'Tech Hints',
      bio: 'tech reviews',
      followersCount: 1000,
      creatorAuthority: 50,
    });

    await svc.indexProduct({
      catalogProductId: 'prod-xm5',
      name: 'Sony WH-1000XM5',
      brand: 'Sony',
      model: 'XM5',
      aliases: ['sony xm5'],
      verificationStatus: 'verified',
      popularity: 80,
    });

    await svc.indexProduct({
      catalogProductId: 'prod-nike',
      name: 'Nike Pegasus',
      brand: 'Nike',
      category: 'shoes',
      popularity: 40,
    });

    return { svc, index, telemetry };
  }

  it('excludes blocked creators and their collections from results, lanes and autocomplete', async () => {
    const { svc } = await seeded();
    const hiddenCreators = new Set(['creator-1']);
    for (const entityType of [undefined, 'collection', 'creator'] as const) {
      const result = await svc.search({ q: 'beach outfits', hiddenCreators, entityType });
      const cards = [...result.results, ...Object.values(result.lanes ?? {}).flat()];
      assert.ok(cards.every(card => card.id !== 'creator-1' && card.id !== 'col-beach'));
    }
    for (const q of ['tech', 'beach']) {
      const { suggestions } = await svc.autocomplete({ q, hiddenCreators });
      assert.ok(suggestions.every(item => item.id !== 'creator-1' && item.id !== 'col-beach'));
    }
    const visible = await svc.search({ q: 'travel gadgets', hiddenCreators });
    assert.ok(visible.results.some(card => card.id === 'col-gadgets'));
  });

  it('returns blended collection + creator + product results', async () => {
    const { svc } = await seeded();
    const res = await svc.search({ q: 'sony xm5', presentation: 'unified' });
    assert.equal(res.intent, 'EXACT_PRODUCT');
    assert.ok(res.results.some((r) => r.entityType === 'product'));
    assert.ok(res.lanes);
    assert.ok(res.lanes!.products.length >= 1);
    assert.equal(res.retrievalMode, 'hybrid');
  });

  it('favors collections for discovery queries', async () => {
    const { svc } = await seeded();
    const res = await svc.search({ q: 'beach outfits', presentation: 'typed' });
    assert.equal(res.intent, 'DISCOVERY');
    assert.ok(res.results.some((r) => r.id === 'col-beach'));
    assert.ok(res.lanes!.collections.length >= 1);
  });

  it('supports lexical-only degraded mode', async () => {
    const { svc } = await seeded();
    const res = await svc.search({ q: 'travel gadgets', lexicalOnly: true });
    assert.equal(res.retrievalMode, 'lexical_only');
    assert.ok(res.results.some((r) => r.id === 'col-gadgets'));
  });

  it('scopes retrieval before ranking and does not show unrelated popular results in an empty tab', async () => {
    const { svc } = await seeded();
    const creator = await svc.search({ q: 'tech', entityType: 'creator', presentation: 'unified' });
    assert.ok(creator.results.length > 0);
    assert.ok(creator.results.every(row => row.entityType === 'creator'));
    const product = await svc.search({ q: 'sony', entityType: 'product', presentation: 'unified' });
    assert.ok(product.results.some(row => row.id === 'prod-xm5'));
    assert.ok(product.results.every(row => row.entityType === 'product'));
    const empty = await svc.search({ q: 'nothingmatchesfixturexyz', entityType: 'creator', presentation: 'unified', lexicalOnly: true });
    assert.deepEqual(empty.results, []);
    assert.equal(empty.zeroResult, true);
    const legacy = await svc.search({ q: 'nothingmatchesfixturexyz', lexicalOnly: true });
    assert.ok(legacy.results.every(row => row.entityType === 'collection'));
  });

  it('finds a matching type even when many other types compete for the bounded candidate set', async () => {
    const { svc } = await seeded();
    for (let i = 0; i < 55; i++) await svc.indexCollection({
      collectionId: `crowded-${i}`, slug: `crowded-${i}`, searchTitle: `Crowded fixture ${i}`,
      searchText: 'crowded fixture', searchEligible: true, contentRevision: 1,
      creator: { creatorId: `owner-${i}`, displayName: 'Fixture', username: `fixture${i}`, avatarRef: null },
    });
    await svc.indexProduct({ catalogProductId: 'only-product', name: 'Crowded fixture product', popularity: 1 });
    const page = await svc.search({ q: 'crowded fixture', entityType: 'product', presentation: 'unified', limit: 5, lexicalOnly: true });
    assert.deepEqual(page.results.map(row => row.id), ['only-product']);
  });

  it('paginates a typed result lane without mixing entities or repeating a page', async () => {
    const { svc } = await seeded();
    for (let i = 0; i < 12; i++) await svc.indexProduct({
      catalogProductId: `typed-${i}`, name: `Typed camera ${i}`, popularity: 12 - i,
    });
    const first = await svc.search({ q: 'Typed camera', entityType: 'product', presentation: 'unified', limit: 5, lexicalOnly: true });
    assert.equal(first.results.length, 5);
    assert.ok(first.nextCursor);
    const second = await svc.search({ q: 'Typed camera', entityType: 'product', presentation: 'unified', limit: 5,
      cursor: first.nextCursor, lexicalOnly: true });
    assert.equal(second.results.length, 5);
    assert.ok([...first.results, ...second.results].every(row => row.entityType === 'product'));
    assert.equal(new Set([...first.results, ...second.results].map(row => row.id)).size, 10);
  });

  it('removes ineligible collections from serving', async () => {
    const { svc } = await seeded();
    await svc.indexCollection({
      collectionId: 'col-beach',
      slug: 'beach-outfits',
      searchTitle: 'Beach outfits for summer',
      searchText: 'linen',
      searchEligible: false,
      contentRevision: 2,
      creator: {
        creatorId: 'creator-1',
        displayName: 'Tech Hints',
        username: 'techhints',
        avatarRef: null,
      },
    });
    const res = await svc.search({ q: 'beach outfits' });
    assert.ok(!res.results.some((r) => r.id === 'col-beach'));
  });

  it('autocomplete returns entity suggestions', async () => {
    const { svc } = await seeded();
    const ac = await svc.autocomplete({ q: 'sony' });
    assert.ok(ac.suggestions.some((s) => s.kind === 'product' || s.text.toLowerCase().includes('sony')));
  });

  it('records search telemetry separately from engagement', async () => {
    const { svc, telemetry } = await seeded();
    await svc.search({ q: 'nike', userId: 'u1' });
    svc.recordClick({
      query: 'nike',
      userId: 'u1',
      clickedId: 'prod-nike',
      clickedEntityType: 'product',
    });
    const events = telemetry.all();
    assert.ok(events.some((e) => e.eventType === 'query'));
    assert.ok(events.some((e) => e.eventType === 'click'));
    assert.deepEqual(telemetry.recentSearches('u1'), ['nike']);
  });

  it('exposes one-way candidates for recommendations', async () => {
    const { svc } = await seeded();
    const cands = await svc.candidatesForRecommendations({ q: 'travel gadgets', limit: 10 });
    assert.ok(cands.length >= 1);
    assert.ok(cands[0]!.id);
  });

  it('refreshes creator snapshots on collections asynchronously', async () => {
    const { svc, index } = await seeded();
    await svc.refreshCreatorSnapshotOnCollections({
      creatorId: 'creator-1',
      displayName: 'Tech Hints Updated',
      username: 'techhints',
      avatarRef: 'avatar-new',
      collectionIds: ['col-beach'],
    });
    const doc = await index.get('collection', 'col-beach');
    assert.ok(doc && doc.entityType === 'collection');
    assert.equal(doc.creator.displayName, 'Tech Hints Updated');
  });

  it('applies nearline engagement mirrors without requiring re-embed success path', async () => {
    const { svc, index } = await seeded();
    await svc.applyCollectionEngagementMirrors('col-beach', {
      viewsCount: 999,
      savesCount: 50,
    });
    const doc = await index.get('collection', 'col-beach');
    assert.ok(doc && doc.entityType === 'collection');
    assert.equal(doc.viewsCount, 999);
    assert.equal(doc.savesCount, 50);
  });

  it('paginates with nextCursor without duplicates', async () => {
    const index = new InMemorySearchIndex();
    const embeddings = new LocalEmbeddingProvider(64);
    const svc = new SearchService(index, embeddings);
    for (let i = 0; i < 12; i++) {
      await svc.indexCollection({
        collectionId: `col-page-${i}`,
        slug: `slug-${i}`,
        searchTitle: `Beach outfits page ${i}`,
        searchText: 'beach outfits linen summer',
        searchEligible: true,
        contentRevision: 1,
        creator: {
          creatorId: `c-${i % 4}`,
          displayName: `Creator ${i}`,
          username: `user${i}`,
          avatarRef: null,
        },
        publishedAt: new Date(Date.now() - i * 1000).toISOString(),
        savesCount: 100 - i,
        viewsCount: 200 - i,
      });
    }
    const page1 = await svc.search({ q: 'beach outfits', limit: 5 });
    assert.equal(page1.results.length, 5);
    assert.ok(page1.nextCursor);
    const page2 = await svc.search({
      q: 'beach outfits',
      limit: 5,
      cursor: page1.nextCursor,
    });
    assert.ok(page2.results.length >= 1);
    const ids1 = new Set(page1.results.map((r) => r.id));
    for (const r of page2.results) {
      assert.equal(ids1.has(r.id), false, `duplicate ${r.id}`);
    }
    // stable: same first page again
    const page1b = await svc.search({ q: 'beach outfits', limit: 5 });
    assert.deepEqual(
      page1b.results.map((r) => r.id),
      page1.results.map((r) => r.id),
    );
    // end of results eventually
    let cursor: string | null = page2.nextCursor;
    let guard = 0;
    while (cursor && guard < 10) {
      const p = await svc.search({ q: 'beach outfits', limit: 5, cursor });
      cursor = p.nextCursor;
      guard++;
    }
    assert.equal(cursor, null);
  });

  it('applies price max from natural-language query', async () => {
    const { svc } = await seeded();
    await svc.indexProduct({
      catalogProductId: 'prod-cheap',
      name: 'Budget Buds',
      brand: 'Generic',
      category: 'headphones',
      popularity: 10,
      priceAmount: 5000,
      priceCurrency: 'INR',
    });
    await svc.indexProduct({
      catalogProductId: 'prod-expensive',
      name: 'Premium Buds',
      brand: 'Sony',
      category: 'headphones',
      popularity: 90,
      priceAmount: 25000,
      priceCurrency: 'INR',
    });
    const res = await svc.search({ q: 'headphones under 15000', presentation: 'typed' });
    const productIds = (res.lanes?.products ?? res.results.filter((r) => r.entityType === 'product')).map(
      (r) => r.id,
    );
    assert.ok(productIds.includes('prod-cheap'));
    assert.equal(productIds.includes('prod-expensive'), false);
  });

  it('includes engagement stats on collection result cards', async () => {
    const { svc } = await seeded();
    const res = await svc.search({ q: 'beach outfits', presentation: 'typed' });
    const col = res.lanes?.collections.find((r) => r.id === 'col-beach');
    assert.ok(col);
    assert.equal(col.viewsCount, 100);
    assert.equal(col.savesCount, 20);
  });

  it('rejects incompatible embedding space on upsert', async () => {
    const index = new InMemorySearchIndex({
      embeddingSpace: {
        embeddingModelId: 'local-feature-hash',
        embeddingVersion: 'v1',
        embeddingDimension: 64,
      },
    });
    const { EmbeddingSpaceMismatchError } = await import('./index/OpenSearchIndex');
    await assert.rejects(
      () =>
        index.upsert({
          id: 'x',
          entityType: 'product',
          catalogProductId: 'x',
          canonicalSlug: null,
          name: 'X',
          brand: null,
          model: null,
          category: null,
          aliases: [],
          verificationStatus: null,
          primaryImageRef: null,
          searchableText: 'x',
          searchEligible: true,
          contentRevision: 1,
          indexedAt: new Date().toISOString(),
          popularity: 0,
          lastVerifiedAt: null,
          priceAmount: null,
          priceCurrency: null,
          embedding: [1, 0, 0],
          embeddingModelId: 'other-model',
          embeddingVersion: 'v9',
          embeddingDimension: 3,
        }),
      EmbeddingSpaceMismatchError,
    );
  });
  it('separates zero matching results from popular fallback cards', async () => {
    const { svc } = await seeded();
    const result = await svc.search({ q: 'zxqvvnonexistentunmatchable', lexicalOnly: true });
    assert.equal(result.matchingResultCount, 0);
    assert.equal(result.fallbackResultCount, result.results.length);
    assert.ok(result.results.length > 0);
  });

});
