import { testSnapshots } from './find/testSnapshot';
import { InMemoryContentSourceRepository } from '../content-source/InMemoryContentSourceRepository';
import { ContentSourceService } from '../content-source/ContentSourceService';
import { ContentSourceProcessor } from '../content-source/processing/ContentSourceProcessor';
import { InMemoryPlaceRepository } from '../place/InMemoryPlaceRepository';
import { PlaceResolver } from '../place/PlaceResolver';
import { syncImportPlaces } from '../place/syncImportPlaces';
import { InMemoryUserImportRepository } from './InMemoryUserImportRepository';
import { InMemoryImportProgressRepository } from './ImportProgressRepository';
import { UserImportService } from './UserImportService';
import type { ExtractedPlaceMention } from '../place/parseReasonerPayload';

export const USER = '11111111-1111-4111-8111-111111111111';
export const OTHER = '22222222-2222-4222-8222-222222222222';
export const PRODUCT = '33333333-3333-4333-8333-333333333333';
export const URL = 'https://www.youtube.com/shorts/dQw4w9WgXcQ';
const mention: ExtractedPlaceMention = {
  name: 'Potato Head', locality: 'Seminyak', city: null, country: null, region: null,
  mentionedAddress: null, category: null, confidence: 0.9, evidence: {}, sources: ['METADATA'],
};

export function harness(options: { leaseClock?: () => number; persistedCheck?:()=>Promise<boolean>; missingExactPhoto?:boolean; productName?:string; products?: boolean; places?: boolean; productGate?: () => Promise<void>; placeGate?: () => Promise<void> } = {}) {
  const sources = new InMemoryContentSourceRepository();
  const imports = new InMemoryUserImportRepository();
  const places = new InMemoryPlaceRepository();
  const progress = new InMemoryImportProgressRepository(options.leaseClock);
  const sourceService = new ContentSourceService(sources, { enqueue: async () => 'fixture-job' });
  let clock = Date.now();
  let extractionCalls = 0;
  let productCalls = 0;
  let searchCalls = 0;
  let providerFails = false;
  const service = new UserImportService(imports, {
    getOrCreate: (url) => sourceService.getOrCreate(url), getById: (id) => sources.findById(id),
    listProducts: (id) => sources.listProducts(id),
    requestProcessing: (params) => sourceService.requestProcessing(params),
    requestReprocessing: (params) => sourceService.requestReprocessing(params),
  }, null, {
    memberships: testSnapshots(imports, { getById: id => sources.findById(id), listProducts: id => sources.listProducts(id) },
      { progress, places: id => places.countByUserImport(id), now: () => clock }), syncPlaces: (row) => syncImportPlaces(places, row),
  }, () => clock);
  const processor = new ContentSourceProcessor({
    sources, userImports: imports, places, progress, hasPersistedResults:options.persistedCheck,
    video: { extract: async () => {
      extractionCalls++;
      return { products: options.products ? [{ name: options.productName ?? 'Fixture camera' }] : [], places: options.places ? [mention] : [],
        extractionMethod: 'cache', cacheHit: true, empty: !options.products, finalStage: 'cache' };
    } },
    web: { enrich: async () => { throw new Error('No web calls allowed'); } },
    resolution: { resolveAndFanOut: async (id) => {
      productCalls++;
      await options.productGate?.();
      for (const product of await sources.listProducts(id)) {
        await sources.bindProductResolution(product.id, { catalogProductId: PRODUCT, discoveredProductId: null, image: options.missingExactPhoto ? null : "https://fixture.invalid/exact-camera.jpg" });
      }
      return (await sources.listProducts(id)).length;
    } },
    placeResolver: new PlaceResolver(places, { name: 'fixture', search: async () => {
      searchCalls++;
      await options.placeGate?.();
      return providerFails ? { ok: false, reason: 'provider_failed' }
        : { ok: true, candidates: [{ providerPlaceId: 'known-place', name: 'Potato Head', locality: 'Seminyak' }] };
    } }),
  });
  return { sources, imports, places, progress, service,
    setClock: (value: number) => { clock = value; }, failProvider: (value: boolean) => { providerFails = value; },
    calls: () => ({ extractionCalls, productCalls, searchCalls }),
    process: (row: { id: string; contentSourceId: string | null }, attemptsMade = 2) => processor.process({
      contentSourceId: row.contentSourceId!, userImportId: row.id,
    }, { attemptsMade, maxAttempts: 3 }),
  };
}

