import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { InMemoryContentSourceRepository } from '../InMemoryContentSourceRepository';
import { InMemoryUserImportRepository } from '../../user-import/InMemoryUserImportRepository';
import type { ContentSourceRecord, VideoExtractionPortResult, WebEnrichmentPortResult } from '../domain/types';
import type { UserImportLookupPort, VideoExtractionPort, WebEnrichmentPort, ContentSourceResolutionPort } from '../ports';
import { ContentSourceTerminalError } from './errors';
import { ContentSourceProcessor, type ContentSourcePlaceResolutionPort } from './ContentSourceProcessor';
import type { PlaceSearchAttempt } from '../../place/decidePlaceMention';
import { InMemoryPlaceRepository } from '../../place/InMemoryPlaceRepository';
import { PlaceResolver } from '../../place/PlaceResolver';
import type { PlaceSearchProvider } from '../../place/PlaceSearchProvider';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const IMPORT_A = '11111111-1111-4111-8111-111111111111';
const IMPORT_B = '22222222-2222-4222-8222-222222222222';
const TRACE = 'trace-phase-3';

type VideoFn = VideoExtractionPort['extract'];
type WebFn = WebEnrichmentPort['enrich'];

function videoResult(
  partial: Partial<VideoExtractionPortResult> & { products?: VideoExtractionPortResult['products'] },
): VideoExtractionPortResult {
  const products = partial.products ?? [];
  return {
    products,
    cacheHit: partial.cacheHit ?? false,
    empty: partial.empty ?? products.length === 0,
    finalStage: partial.finalStage ?? 'stage1',
    extractionMethod: partial.extractionMethod ?? (partial.cacheHit ? 'cache' : 'ai_extract'),
    places: partial.places,
  };
}

async function insertQueued(
  repo: InMemoryContentSourceRepository,
  kind: 'VIDEO' | 'WEB_PAGE',
): Promise<ContentSourceRecord> {
  return repo.insert({
    platform: kind === 'VIDEO' ? 'youtube' : 'web',
    externalId: kind === 'VIDEO' ? 'dQw4w9WgXcQ' : 'm_webmug000000000000000000000',
    canonicalUrl:
      kind === 'VIDEO'
        ? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
        : 'https://shop.example.com/p/mug',
    mediaKind: kind,
    processingStatus: 'QUEUED',
    pipelineVersion: 'test',
  });
}

async function addImport(
  imports: InMemoryUserImportRepository,
  params: { userId: string; contentSourceId: string; url: string },
) {
  await imports.insert({
    userId: params.userId,
    rawInput: params.url,
    sourceUrl: params.url,
    normalizedUrl: params.url,
    dedupeKey: `${params.userId}:${params.url}`,
    platform: 'youtube',
    contentSourceId: params.contentSourceId,
    status: 'RECEIVED',
  });
}

function createHarness(
  options: {
    userImports?: UserImportLookupPort;
    video?: VideoFn;
    web?: WebFn;
    resolution?: ContentSourceResolutionPort;
    enrichPlacePhoto?: (id: string) => Promise<void>;
    places?: InMemoryPlaceRepository;
    placeResolver?: ContentSourcePlaceResolutionPort;
  } = {},
) {
  const sources = new InMemoryContentSourceRepository();
  const imports = new InMemoryUserImportRepository();
  const videoCalls: ContentSourceRecord[] = [];
  const webCalls: ContentSourceRecord[] = [];
  const catalogWrites: string[] = [];
  const bagWrites: string[] = [];
  const resolverCalls: string[] = [];

  const video: VideoExtractionPort = {
    extract: async (params) => {
      videoCalls.push(params.contentSource);
      assert.equal(params.traceId.includes(USER_A), false);
      if (options.video) return options.video(params);
      return videoResult({ products: [], empty: true });
    },
  };
  const web: WebEnrichmentPort = {
    enrich: async (params) => {
      webCalls.push(params.contentSource);
      if (options.web) return options.web(params);
      return { candidate: null, empty: true } satisfies WebEnrichmentPortResult;
    },
  };
  const userImports: UserImportLookupPort = {
    listByContentSourceId: async (id) =>
      (await imports.listByContentSourceId(id)).map((row) => ({ id: row.id, userId: row.userId })),
  };

  const processor = new ContentSourceProcessor({
    sources,
    userImports: options.userImports ?? userImports,
    video,
    web,
    processorVersion: 'test-processor',
    resolution: options.resolution ?? null,
    enrichPlacePhoto: options.enrichPlacePhoto,
    places: options.places ?? null,
    placeResolver: options.placeResolver ?? null,
  });

  return {
    sources,
    imports,
    videoCalls,
    webCalls,
    catalogWrites,
    bagWrites,
    resolverCalls,
    processor,
    assertNoProductWrites() {
      assert.equal(catalogWrites.length, 0);
      assert.equal(bagWrites.length, 0);
      assert.equal(resolverCalls.length, 0);
    },
  };
}

const TWO_PRODUCTS: VideoExtractionPortResult['products'] = [
  {
    name: 'Sony WH-1000XM5',
    brand: 'Sony',
    model: 'WH-1000XM5',
    category: 'headphones',
    confidence: 0.9,
    sources: ['METADATA'],
    sortOrder: 1,
  },
  {
    name: 'Bose QuietComfort',
    brand: 'Bose',
    category: 'headphones',
    confidence: 0.8,
    sources: ['TRANSCRIPT'],
    sortOrder: 2,
  },
];

describe('ContentSourceProcessor video', () => {
  it('reuses a cached extraction result', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS, cacheHit: true, finalStage: 'cache' }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');

    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });

    const stored = await harness.sources.findById(source.id);
    const products = await harness.sources.listProducts(source.id);
    assert.equal(stored?.processingStatus, 'READY');
    assert.equal(stored?.candidateCount, 0);
    assert.equal(products.length, 2);
    assert.equal(products[0]?.extractionMethod, 'cache');
    assert.equal(products[0]?.name, 'Sony WH-1000XM5');
    assert.equal(products[1]?.name, 'Bose QuietComfort');
    assert.equal(harness.videoCalls.length, 1);
    harness.assertNoProductWrites();
  });

  it('runs uncached extraction once for a source', async () => {
    let runs = 0;
    const harness = createHarness({
      video: async () => {
        runs += 1;
        return videoResult({ products: TWO_PRODUCTS, cacheHit: false, finalStage: 'stage1' });
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');

    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_B,
      traceId: TRACE,
    });

    assert.equal(runs, 1);
    assert.equal((await harness.sources.listProducts(source.id)).length, 2);
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'READY');
  });

  it('maps source identity onto the video extraction port, not a user import', async () => {
    const harness = createHarness({
      video: async ({ contentSource, traceId }) => {
        assert.equal(contentSource.platform, 'youtube');
        assert.equal(contentSource.externalId, 'dQw4w9WgXcQ');
        assert.equal(contentSource.mediaKind, 'VIDEO');
        assert.equal(traceId, TRACE);
        return videoResult({ products: [TWO_PRODUCTS[0]!] });
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.equal(harness.videoCalls[0]?.id, source.id);
  });

  it('persists multiple products for one source', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products.map((p) => p.position).join(','), '1,2');
    assert.equal(products[0]?.brand, 'Sony');
    assert.equal(products[0]?.model, 'WH-1000XM5');
  });

  it('marks extraction failure as terminal FAILED', async () => {
    const harness = createHarness({
      video: async () => {
        throw new ContentSourceTerminalError('This video could not be loaded', 'SOURCE_UNAVAILABLE');
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'FAILED');
    assert.match(stored?.failureReason ?? '', /could not be loaded/);
    assert.equal((await harness.sources.listProducts(source.id)).length, 0);
  });

  it('treats a successful no-product extract as READY, not FAILED', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: [], empty: true, finalStage: 'stage1' }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'READY');
    assert.equal(stored?.candidateCount, 0);
    assert.equal(stored?.failureReason, null);
    assert.equal((await harness.sources.listProducts(source.id)).length, 0);
  });
});

describe('ContentSourceProcessor web', () => {
  it('calls the existing enrichment path and persists one candidate', async () => {
    const harness = createHarness({
      web: async ({ contentSource }) => {
        assert.equal(contentSource.canonicalUrl!, 'https://shop.example.com/p/mug');
        return {
          empty: false,
          candidate: {
            name: 'Stoneware Mug',
            brand: 'Example',
            category: null,
            price: '$24',
            currency: 'USD',
            image: 'https://cdn.example.com/mug.jpg',
            merchantUrl: 'https://shop.example.com/p/mug',
            evidence: { provider: 'tavily' },
          },
        };
      },
    });
    const source = await insertQueued(harness.sources, 'WEB_PAGE');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const products = await harness.sources.listProducts(source.id);
    assert.equal(harness.webCalls.length, 1);
    assert.equal(harness.videoCalls.length, 0);
    assert.equal(products.length, 1);
    assert.equal(products[0]?.name, 'Stoneware Mug');
    assert.equal(products[0]?.extractionMethod, 'merchant_enrichment');
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'READY');
  });

  it('treats enrichment-without-product as READY with zero candidates', async () => {
    const harness = createHarness({
      web: async () => ({ candidate: null, empty: true }),
    });
    const source = await insertQueued(harness.sources, 'WEB_PAGE');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'READY');
    assert.equal((await harness.sources.findById(source.id))?.candidateCount, 0);
  });

  it('retries thrown enrichment failures without marking FAILED', async () => {
    const harness = createHarness({
      web: async () => {
        throw new Error('tavily timeout');
      },
    });
    const source = await insertQueued(harness.sources, 'WEB_PAGE');
    await assert.rejects(
      () =>
        harness.processor.process(
          { contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE },
          { attemptsMade: 0, maxAttempts: 3 },
        ),
      /tavily timeout/,
    );
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'PROCESSING');
    assert.equal(stored?.failureReason, null);
  });
});

describe('ContentSourceProcessor global reuse', () => {
  it('stores one shared result for two user imports of the same source', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: source.canonicalUrl!,
    });
    await addImport(harness.imports, {
      userId: USER_B,
      contentSourceId: source.id,
      url: source.canonicalUrl!,
    });

    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_B,
      traceId: TRACE,
    });

    const listed = await harness.imports.listByContentSourceId(source.id);
    assert.equal(listed.length, 2);
    assert.equal(harness.videoCalls.length, 1);
    assert.equal((await harness.sources.listProducts(source.id)).length, 2);
    assert.equal(harness.sources.products.size, 2);
    harness.assertNoProductWrites();
  });
});

describe('ContentSourceProcessor idempotency and state', () => {
  it('does not duplicate candidates when the worker runs twice', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    const job = { contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE };
    await harness.processor.process(job);
    const afterFirst = await harness.sources.findById(source.id);
    assert.equal(afterFirst?.processingStatus, 'READY');

    // Simulate a redelivered job after a crash that left PROCESSING claimable.
    const current = harness.sources.sources.get(source.id);
    assert.ok(current);
    current.processingStatus = 'QUEUED';
    await harness.processor.process(job);

    const products = await harness.sources.listProducts(source.id);
    assert.equal(products.length, 2);
    assert.equal(harness.sources.products.size, 2);
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'READY');
  });

  it('moves QUEUED → PROCESSING → READY', async () => {
    let seenStatus: string | null = null;
    const harness = createHarness({
      video: async ({ contentSource }) => {
        seenStatus = contentSource.processingStatus;
        return videoResult({ products: [TWO_PRODUCTS[0]!] });
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    assert.equal(source.processingStatus, 'QUEUED');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.equal(seenStatus, 'PROCESSING');
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'READY');
  });

  it('leaves PROCESSING on a retryable failure and FAILED on the last attempt', async () => {
    const harness = createHarness({
      video: async () => {
        throw new Error('openai 429');
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    const job = { contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE };

    await assert.rejects(
      () => harness.processor.process(job, { attemptsMade: 0, maxAttempts: 3 }),
      /openai 429/,
    );
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'PROCESSING');

    await assert.rejects(
      () => harness.processor.process(job, { attemptsMade: 2, maxAttempts: 3 }),
      /openai 429/,
    );
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'FAILED');
    assert.match(stored?.failureReason ?? '', /openai 429/);
  });

  it('skips a missing source without throwing', async () => {
    const harness = createHarness();
    await harness.processor.process({
      contentSourceId: '00000000-0000-4000-8000-000000000000',
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.equal(harness.videoCalls.length, 0);
  });

  it('does not reprocess a READY source', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    const job = { contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE };
    await harness.processor.process(job);
    await harness.processor.process(job);
    assert.equal(harness.videoCalls.length, 1);
  });

  it('runs resolution after candidates persist', async () => {
    const resolved: string[] = [];
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
      resolution: {
        resolveAndFanOut: async (id) => {
          resolved.push(id);
          return 2;
        },
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.deepEqual(resolved, [source.id]);
    assert.equal((await harness.sources.findById(source.id))?.processingStatus, 'READY');
    assert.equal((await harness.sources.listProducts(source.id)).length, 2);
  });

  it('marks ready with the attached count, including zero when nothing validates', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
      resolution: {
        resolveAndFanOut: async () => 0,
      },
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'READY');
    assert.equal(stored?.candidateCount, 0);
    assert.equal((await harness.sources.listProducts(source.id)).length, 2);
  });
});

describe('ContentSourceProcessor place leads', () => {
  it('saves a specific place as an unresolved lead and drops a generic name', async () => {
    const places = new InMemoryPlaceRepository();
    const harness = createHarness({
      places,
      video: async () =>
        videoResult({
          products: [TWO_PRODUCTS[0]!],
          places: [
            {
              name: 'Cafe',
              category: 'cafe',
              locality: 'Seminyak',
              city: null,
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.9,
              evidence: {},
              sources: ['TRANSCRIPT'],
            },
            {
              name: 'Cafe de Flore',
              category: 'cafe',
              locality: null,
              city: 'Paris',
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.8,
              evidence: { summary: 'named in the title' },
              sources: ['METADATA'],
            },
          ],
        }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });

    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });

    assert.equal(places.places.size, 0);
    const hypotheses = await places.listHypotheses(source.id);
    assert.equal(hypotheses.length, 1);
    assert.equal(hypotheses[0]?.extractedName, 'Cafe de Flore');
    assert.equal(hypotheses[0]?.resolutionState, 'unresolved');
    assert.equal(hypotheses[0]?.unresolvedReason, 'pending_resolution');
    assert.equal(hypotheses[0]?.placeId, null);
    assert.equal(hypotheses[0]?.city, 'Paris');
    const saves = await places.listSavesByUser(USER_A);
    assert.equal(saves.length, 1);
    assert.equal(saves[0]?.placeId, null);
    assert.equal((await harness.sources.listProducts(source.id)).length, 1);
  });

  it('does not persist a venue product that is also a kept place, and keeps merchandise', async () => {
    const places = new InMemoryPlaceRepository();
    const harness = createHarness({
      places,
      video: async () =>
        videoResult({
          products: [
            {
              name: 'Fairfield by Marriott Airport Hotel Mumbai',
              category: 'travel',
              brand: 'Marriott',
              confidence: 0.95,
              sources: ['METADATA'],
              sortOrder: 1,
            },
            {
              name: 'Potato Head T-shirt',
              category: 'fashion',
              brand: null,
              confidence: 0.9,
              sources: ['TRANSCRIPT'],
              sortOrder: 2,
            },
          ],
          places: [
            {
              name: 'Fairfield by Marriott Airport Hotel Mumbai',
              category: 'hotel',
              locality: null,
              city: 'Mumbai',
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.9,
              evidence: {},
              sources: ['METADATA'],
            },
            {
              name: 'Potato Head',
              category: 'beach',
              locality: 'Seminyak',
              city: null,
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.8,
              evidence: {},
              sources: ['TRANSCRIPT'],
            },
          ],
        }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const products = await harness.sources.listProducts(source.id);
    assert.equal(products.length, 1);
    assert.equal(products[0]?.name, 'Potato Head T-shirt');
    const hypotheses = await places.listHypotheses(source.id);
    assert.ok(hypotheses.some((row) => row.extractedName === 'Fairfield by Marriott Airport Hotel Mumbai'));
    assert.ok(hypotheses.some((row) => row.extractedName === 'Potato Head'));
  });

  it('does not create place rows from a web page', async () => {
    const places = new InMemoryPlaceRepository();
    const harness = createHarness({
      places,
      web: async () => ({
        candidate: {
          name: 'Cafe Mug',
          brand: null,
          category: null,
          price: null,
          currency: null,
          image: null,
          merchantUrl: 'https://shop.example.com/p/mug',
          evidence: {},
        },
        empty: false,
      }),
    });
    const source = await insertQueued(harness.sources, 'WEB_PAGE');
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.equal((await places.listHypotheses(source.id)).length, 0);
    assert.equal(places.places.size, 0);
  });

  it('keeps an unresolved lead when place search times out and still attaches products', async () => {
    const places = new InMemoryPlaceRepository();
    const queries: string[] = [];
    const search: PlaceSearchProvider = {
      name: 'google',
      search: (query, signal) => {
        queries.push(query);
        return new Promise<PlaceSearchAttempt>((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('late')), 1000);
          signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          });
        });
      },
    };
    let productResolveCalls = 0;
    const harness = createHarness({
      places,
      placeResolver: new PlaceResolver(places, search, 30),
      resolution: {
        resolveAndFanOut: async () => {
          productResolveCalls += 1;
          return 1;
        },
      },
      video: async () =>
        videoResult({
          products: [TWO_PRODUCTS[0]!],
          places: [
            {
              name: 'Tanah Lot',
              category: 'temple',
              locality: null,
              city: null,
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.9,
              evidence: {},
              sources: ['TRANSCRIPT'],
            },
          ],
        }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'READY');
    assert.equal(stored?.candidateCount, 1);
    assert.equal(productResolveCalls, 1);
    assert.deepEqual(queries, ['Tanah Lot']);
    assert.equal(places.places.size, 0);
    const hypotheses = await places.listHypotheses(source.id);
    assert.equal(hypotheses.length, 1);
    assert.equal(hypotheses[0]?.resolutionState, 'unresolved');
    assert.equal(hypotheses[0]?.unresolvedReason, 'provider_failed');
    assert.equal(hypotheses[0]?.placeId, null);
    const saves = await places.listSavesByUser(USER_A);
    assert.equal(saves.length, 1);
    assert.equal(saves[0]?.placeId, null);
  });

  it('resolves places and products in parallel and marks ready only after both settle', async () => {
    const places = new InMemoryPlaceRepository();
    const events: string[] = [];
    const search: PlaceSearchProvider = {
      name: 'google',
      search: async () => {
        events.push('place-start');
        await new Promise((resolve) => setTimeout(resolve, 40));
        events.push('place-end');
        return {
          ok: true,
          candidates: [
            { providerPlaceId: 'ChIJ-potato', name: 'Potato Head', locality: 'Seminyak' },
          ],
        };
      },
    };
    const harness = createHarness({
      places,
      enrichPlacePhoto: async id => {
        assert.ok(places.places.has(id));
        await new Promise(resolve => setTimeout(resolve, 5));
        events.push('public-photo-settled');
      },
      placeResolver: new PlaceResolver(places, search, 1000),
      resolution: {
        resolveAndFanOut: async () => {
          events.push('product-start');
          await new Promise((resolve) => setTimeout(resolve, 40));
          events.push('product-end');
          return 1;
        },
      },
      video: async () =>
        videoResult({
          products: [TWO_PRODUCTS[0]!],
          places: [
            {
              name: 'Potato Head',
              category: 'beach',
              locality: 'Seminyak',
              city: null,
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.9,
              evidence: {},
              sources: ['TRANSCRIPT'],
            },
          ],
        }),
    });
    const originalMarkReady = harness.sources.markReady.bind(harness.sources);
    harness.sources.markReady = async (id, params) => {
      events.push('mark-ready');
      return originalMarkReady(id, params);
    };
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    assert.ok(events.indexOf('product-start') < events.indexOf('place-end'));
    assert.ok(events.indexOf('place-start') < events.indexOf('product-end'));
    assert.equal(events.includes('public-photo-settled'),false);
    for (let i=0;i<50 && !events.includes('public-photo-settled');i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(events.filter(event => event === 'public-photo-settled').length, 1);
    assert.ok(events.indexOf('mark-ready') < events.indexOf('public-photo-settled'));
    assert.ok(events.indexOf('mark-ready') > events.indexOf('place-end'));
    assert.ok(events.indexOf('mark-ready') > events.indexOf('product-end'));
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'READY');
    assert.equal(stored?.candidateCount, 1);
    assert.equal(places.places.size, 1);
    const saves = await places.listSavesByUser(USER_A);
    assert.equal(saves.length, 1);
    assert.equal(saves[0]?.placeId, [...places.places.values()][0]?.id);
  });

  it('saves unresolved leads when place resolution throws and still attaches products', async () => {
    const places = new InMemoryPlaceRepository();
    const harness = createHarness({
      places,
      placeResolver: {
        resolveMentions: async () => {
          throw new Error('place exploded');
        },
      },
      resolution: {
        resolveAndFanOut: async () => 1,
      },
      video: async () =>
        videoResult({
          products: [TWO_PRODUCTS[0]!],
          places: [
            {
              name: 'Cafe',
              category: 'cafe',
              locality: 'Seminyak',
              city: null,
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.9,
              evidence: {},
              sources: ['TRANSCRIPT'],
            },
            {
              name: 'Cafe de Flore',
              category: 'cafe',
              locality: null,
              city: 'Paris',
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.8,
              evidence: {},
              sources: ['METADATA'],
            },
          ],
        }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    await harness.processor.process({
      contentSourceId: source.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'READY');
    assert.equal(stored?.candidateCount, 1);
    assert.equal(places.places.size, 0);
    const hypotheses = await places.listHypotheses(source.id);
    assert.equal(hypotheses.length, 1);
    assert.equal(hypotheses[0]?.extractedName, 'Cafe de Flore');
    assert.equal(hypotheses[0]?.resolutionState, 'unresolved');
    assert.equal(hypotheses[0]?.placeId, null);
    assert.equal((await places.listSavesByUser(USER_A)).length, 1);
  });

  it('still writes place leads when product resolution fails and does not mark ready', async () => {
    const places = new InMemoryPlaceRepository();
    const harness = createHarness({
      places,
      placeResolver: new PlaceResolver(places, {
        name: 'google',
        search: async () => {
          throw new Error('search must not be called');
        },
      }),
      resolution: {
        resolveAndFanOut: async () => {
          throw new Error('product exploded');
        },
      },
      video: async () =>
        videoResult({
          products: [TWO_PRODUCTS[0]!],
          places: [
            {
              name: 'Cafe de Flore',
              category: 'cafe',
              locality: null,
              city: null,
              region: null,
              country: null,
              mentionedAddress: null,
              confidence: 0.8,
              evidence: {},
              sources: ['METADATA'],
            },
          ],
        }),
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await addImport(harness.imports, {
      userId: USER_A,
      contentSourceId: source.id,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    await assert.rejects(
      () =>
        harness.processor.process({
          contentSourceId: source.id,
          userImportId: IMPORT_A,
          traceId: TRACE,
        }),
      /product exploded/,
    );
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'PROCESSING');
    assert.equal(places.places.size, 0);
    const hypotheses = await places.listHypotheses(source.id);
    assert.equal(hypotheses.length, 1);
    assert.equal(hypotheses[0]?.extractedName, 'Cafe de Flore');
    assert.equal(hypotheses[0]?.unresolvedReason, 'name_not_distinctive');
    assert.equal(hypotheses[0]?.placeId, null);
    assert.equal((await places.listSavesByUser(USER_A)).length, 1);
  });
});

describe('ContentSourceProcessor negative scope', () => {
  it('does not write catalog, discovered products, Bag, or invoke ShoppingResolver', async () => {
    const harness = createHarness({
      video: async () => videoResult({ products: TWO_PRODUCTS }),
      web: async () => ({ candidate: null, empty: true }),
    });
    const video = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({
      contentSourceId: video.id,
      userImportId: IMPORT_A,
      traceId: TRACE,
    });
    harness.assertNoProductWrites();

    const files = [
      'ContentSourceProcessor.ts',
      'mapCandidates.ts',
      'errors.ts',
      'createProcessor.ts',
    ].map((file) => readFileSync(join(__dirname, file), 'utf8'));
    for (const src of files) {
      assert.doesNotMatch(src, /catalog_products|discovered_products|cart_items/);
      assert.doesNotMatch(src, /ShoppingResolver|resolveIngestDrafts|ProductResolver/);
      assert.doesNotMatch(src, /from ['"].*CartService['"]/);
    }

    const videoAdapter = readFileSync(join(__dirname, 'videoAdapter.ts'), 'utf8');
    assert.match(videoAdapter, /runProgressiveExtract/);
    assert.doesNotMatch(videoAdapter, /class .*Reasoner|new OpenAi/);

    const webAdapter = readFileSync(join(__dirname, 'webAdapter.ts'), 'utf8');
    assert.match(webAdapter, /MerchantEnrichmentService/);
    assert.match(webAdapter, /canonicalizeProductUrl/);
    assert.match(webAdapter, /from ['"].*urlCanonicalization['"]/);
    assert.doesNotMatch(webAdapter, /class .*Canonicaliz|function canonicalizeProductUrl/);

    const extract = readFileSync(join(__dirname, '../../stages/progressiveExtract.ts'), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line))
      .join('\n');
    assert.match(extract, /OpenAiReasonerProvider/);
    assert.match(extract, /getVideoExtractionCache/);
    assert.match(extract, /setVideoExtractionCache/);
    assert.match(extract, /needsStage2Enrichment/);
    assert.doesNotMatch(extract, /catalog_products|cart_items|discovered_products/);
    assert.doesNotMatch(extract, /resolveIngestDrafts|ShoppingResolver/);
  });
});


for (const populated of [false, true]) it(`propagates stored extraction metadata while preserving populated display fields (${populated})`, async () => {
  const result: VideoExtractionPortResult = { ...videoResult({ products: [] }),
    metadata: { title: 'Cached source', thumbnailUrl: 'https://fixture.invalid/cached.jpg' } };
  const { sources, processor } = createHarness({ video: async () => result });
  const source = await insertQueued(sources, 'VIDEO');
  if (populated) await sources.patchDisplay(source.id, { title: 'Existing title', thumbnailUrl: 'https://fixture.invalid/existing.jpg' });
  await processor.process({ contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE });
  const stored = await sources.findById(source.id);
  assert.equal(stored?.processingStatus, 'READY');
  assert.equal(stored?.thumbnailUrl, populated ? 'https://fixture.invalid/existing.jpg' : 'https://fixture.invalid/cached.jpg');
  assert.equal(stored?.title, populated ? 'Existing title' : 'Cached source');
});

it('a display metadata failure preserves extraction success and adds no extraction calls', async () => {
  let calls = 0;
  const { sources, processor } = createHarness({ video: async () => {
    calls++;
    return { ...videoResult({ products: [] }), metadata: { title: 'Cached', thumbnailUrl: 'https://fixture.invalid/cached.jpg' } };
  } });
  const source = await insertQueued(sources, 'VIDEO');
  sources.patchDisplay = async () => { throw new Error('display temporarily unavailable'); };
  await processor.process({ contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE });
  assert.equal((await sources.findById(source.id))?.processingStatus, 'READY');
  assert.equal(calls, 1);
});


it('invalid thumbnail metadata is not persisted and does not cause a retry/provider call', async () => {
  for (const thumbnailUrl of ['https://', 'javascript:alert(1)', 'https://user:password@fixture.invalid/image.jpg']) {
    const { sources, processor } = createHarness({ video: async () => ({
      ...videoResult({ products: [] }), metadata: { title: '', thumbnailUrl },
    }) });
    const source = await insertQueued(sources, 'VIDEO');
    await processor.process({ contentSourceId: source.id, userImportId: IMPORT_A, traceId: TRACE });
    const stored = await sources.findById(source.id);
    assert.equal(stored?.processingStatus, 'READY'); assert.equal(stored?.thumbnailUrl ?? null, null);
  }
});

it('settles exhausted video evidence on the first attempt while retaining the title finding', async () => {
  const harness = createHarness({video: async () => ({
    ...videoResult({products:[TWO_PRODUCTS[0]!]}), productsIncomplete:true, youtubeEvidenceExhausted:true,
  })});
  const source = await insertQueued(harness.sources,'VIDEO');
  await harness.processor.process({contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE},
    {attemptsMade:0,maxAttempts:3});
  assert.notEqual((await harness.sources.findById(source.id))?.processingStatus,'PROCESSING');
  assert.equal((await harness.sources.listProducts(source.id))[0]?.name,TWO_PRODUCTS[0]!.name);
});

it('keeps the same title finding and row ID while a throttled video waits and recovers', async () => {
  const { YoutubeRateLimited } = await import('../../providers/video/youtubeCooldown');
  let calls = 0;
  const retryAt = Date.now()+300_000;
  const harness = createHarness({video: async () => ({
    ...videoResult({products:[TWO_PRODUCTS[0]!]}),
    ...(calls++ === 0 ? {productsIncomplete:true,youtubeRetryAt:retryAt} : {}),
  })});
  const source = await insertQueued(harness.sources,'VIDEO');
  const job = {contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE};
  await assert.rejects(harness.processor.process(job),e => e instanceof YoutubeRateLimited && e.retryAt===retryAt);
  assert.equal((await harness.sources.findById(source.id))?.processingStatus,'PROCESSING');
  const [partial] = await harness.sources.listProducts(source.id);
  assert.equal(partial.name,TWO_PRODUCTS[0]!.name);
  await harness.processor.process({...job,youtubeRecovery:true});
  assert.equal((await harness.sources.findById(source.id))?.processingStatus,'READY');
  assert.deepEqual((await harness.sources.listProducts(source.id)).map(p=>p.id),[partial.id]);
});

it('finishes an empty Find after the single delayed recovery is throttled again', async () => {
  const harness = createHarness({video:async()=>({...videoResult({}),productsIncomplete:true,youtubeRetryAt:Date.now()+300_000})});
  const source = await insertQueued(harness.sources,'VIDEO');
  await harness.processor.process({contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE,youtubeRecovery:true});
  const stored = await harness.sources.findById(source.id);
  assert.equal(stored?.processingStatus,'FAILED');
  assert.match(stored?.failureReason ?? '',/YouTube temporarily limited/);
});

it('rechecks active intent before branch dispatch after shared extraction', async t => {
  const previous = process.env.FIND_SCOPED_BRANCHES_ENABLED;
  process.env.FIND_SCOPED_BRANCHES_ENABLED = 'true';
  t.after(() => {
    if (previous === undefined) delete process.env.FIND_SCOPED_BRANCHES_ENABLED;
    else process.env.FIND_SCOPED_BRANCHES_ENABLED = previous;
  });
  let kind: 'both'|'place' = 'both';
  const harness = createHarness({
    userImports: {listByContentSourceId: async () => [{id:IMPORT_A,userId:USER_A,interestKind:kind}]},
    video: async params => {
      assert.deepEqual(params.branches,{products:true,places:true});
      kind = 'place';
      return videoResult({products:TWO_PRODUCTS});
    },
  });
  const source = await insertQueued(harness.sources,'VIDEO');
  await harness.processor.process({contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE});
  assert.deepEqual(await harness.sources.listProducts(source.id),[]);
  assert.equal((await harness.sources.findById(source.id))?.processingStatus,'READY');
  const web = await insertQueued(harness.sources,'WEB_PAGE');
  await harness.processor.process({contentSourceId:web.id,userImportId:IMPORT_A,traceId:TRACE});
  assert.equal(harness.webCalls.length,0);
});

it('scoped retries preserve card IDs when products swap positions or a retry returns empty',async t=>{
  const previous=process.env.FIND_SCOPED_BRANCHES_ENABLED;
  process.env.FIND_SCOPED_BRANCHES_ENABLED='true';
  t.after(()=>{if(previous===undefined)delete process.env.FIND_SCOPED_BRANCHES_ENABLED;else process.env.FIND_SCOPED_BRANCHES_ENABLED=previous;});
  let products=TWO_PRODUCTS;
  const harness=createHarness({video:async()=>videoResult({products}),
    userImports:{listByContentSourceId:async()=>[{id:IMPORT_A,userId:USER_A,interestKind:'product'}]}});
  const source=await insertQueued(harness.sources,'VIDEO');
  const job={contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE};
  await harness.processor.process(job);
  const identity=async()=>Object.fromEntries((await harness.sources.listProducts(source.id)).map(p=>[p.name,p.id]));
  const first=await identity();
  products=[...TWO_PRODUCTS].reverse().map((p,i)=>({...p,sortOrder:i+1}));
  for(const snapshot of [products,[]]) {
    products=snapshot;
    await harness.sources.markRequeue(source.id,new Date().toISOString());
    await harness.processor.process(job);
    assert.deepEqual(await identity(),first);
  }
});

it('late exact evidence refines the early row while another visible instance keeps its own ID',async t=>{
  const flag=process.env.FIND_SCOPED_BRANCHES_ENABLED;
  process.env.FIND_SCOPED_BRANCHES_ENABLED='true';
  t.after(()=>{if(flag===undefined)delete process.env.FIND_SCOPED_BRANCHES_ENABLED;else process.env.FIND_SCOPED_BRANCHES_ENABLED=flag;});
  const region=(x:number)=>({frame:'asset:dddddddd-dddd-4ddd-8ddd-dddddddddddd',box:{x,y:0.1,w:0.3,h:0.6}});
  const pack=(x:number)=>({name:'Black backpack',category:'bags',sources:['VISION'],confidence:0.92,
    evidence:{objectRegions:[region(x)],frames:[{frameIndex:1,timestampMs:2000,storagePath:region(x).frame}]}});
  const a=pack(0.1), b=pack(0.65);
  let original:string|undefined;
  let other:string|undefined;
  const calls:string[][]=[];
  const harness=createHarness({userImports:{listByContentSourceId:async()=>[{id:IMPORT_A,userId:USER_A}]},
    video:async params=>{
      params.onEvidence?.({...videoResult({products:[a,b]}),productsSettled:true});
      return videoResult({products:[b,{...a,name:'Trail 24 backpack',brand:'Fixture',model:'Trail 24',sources:['OCR']}]});
    },
    resolution:{resolveAndFanOut:async(sourceId,_owner,ids)=>{
      const rows=await harness.sources.listProducts(sourceId);
      calls.push(ids?[...ids]:rows.map(r=>r.id));
      if(!ids){original=rows[0]?.id;other=rows[1]?.id;}
      else for(const id of ids) await harness.sources.bindProductResolution(id,{catalogProductId:'verified-fixture',discoveredProductId:null});
      return 1;
    }}});
  const source=await insertQueued(harness.sources,'VIDEO');
  await harness.processor.process({contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE});
  const rows=await harness.sources.listProducts(source.id);
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.id===original)?.model,'Trail 24');
  assert.equal(rows.find(r=>r.id===original)?.catalogProductId,'verified-fixture');
  assert.equal(rows.find(r=>r.id===other)?.name,'Black backpack');
  assert.deepEqual(calls[1],[original]);
});

for (const image of [null, 'https://cdn.example/jbl.jpg']) {
  it(`gates exact product completion on its stored photo (image=${image})`, async () => {
    const harness = createHarness({
      userImports: {listByContentSourceId:async()=>[{id:IMPORT_A,userId:USER_A}]},
      video: async () => videoResult({ products: [TWO_PRODUCTS[0]!] }),
      resolution: { resolveAndFanOut: async (sourceId) => {
        const [row] = await harness.sources.listProducts(sourceId);
        await harness.sources.bindProductResolution(row.id, {catalogProductId:null,discoveredProductId:USER_A,image});
        return 1;
      }},
    });
    const source = await insertQueued(harness.sources, 'VIDEO');
    await harness.processor.process({contentSourceId:source.id,userImportId:IMPORT_A,traceId:TRACE});
    const stored = await harness.sources.findById(source.id);
    assert.equal(stored?.processingStatus, image ? 'READY' : 'FAILED');
    assert.equal((await harness.sources.listProducts(source.id))[0]?.discoveredProductId, USER_A);
  });
}
