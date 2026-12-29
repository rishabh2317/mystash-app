/** Wire contract shared with the current mobile app. No runtime dependencies. */
export type StashSyncState = 'pending' | 'complete' | 'failed';
export type FindOutcome = {
  version: 1;
  category: 'processing' | 'completed' | 'attention';
  result: 'found' | 'partial' | 'empty' | 'failed' | 'pending';
  products: 'running' | 'complete' | 'failed' | 'unknown';
  places: 'running' | 'complete' | 'failed' | 'unknown';
  discoveryProducts?: number;
  foundProducts: number; foundPlaces: number; resolvedPlaces: number; unverifiedPlaces: number; savedProducts: number; savedPlaces: number;
  stashSync: StashSyncState | 'unavailable';
  canRetryExtraction: boolean; canRetrySaving: boolean;
  extractionActive: boolean; delayed: boolean; finishedAt: string | null;
};

/** Reject incompatible responses instead of fabricating completed or empty Finds. */
export function readFindOutcome(value: unknown): FindOutcome {
  if (!value || typeof value !== 'object') throw new Error('Find outcome unavailable');
  const r = value as Record<string, unknown>;
  if ((r.discoveryProducts !== undefined && (!Number.isSafeInteger(r.discoveryProducts) || Number(r.discoveryProducts)<0)) || r.version !== 1 || !['processing','completed','attention'].includes(String(r.category))
    || !['found','partial','empty','failed','pending'].includes(String(r.result))
    || !['pending','complete','failed','unavailable'].includes(String(r.stashSync))
    || !['products','places'].every(k => ['running','complete','failed','unknown'].includes(String(r[k])))
    || !['foundProducts','foundPlaces','resolvedPlaces','unverifiedPlaces','savedProducts','savedPlaces'].every(k => Number.isSafeInteger(r[k]) && Number(r[k]) >= 0)
    || Number(r.resolvedPlaces)+Number(r.unverifiedPlaces)!==r.foundPlaces
    || !['canRetryExtraction','canRetrySaving','extractionActive','delayed'].every(k => typeof r[k] === 'boolean')
    || !(r.finishedAt === null || typeof r.finishedAt === 'string')) throw new Error('Incompatible Find outcome');
  return r as FindOutcome;
}

export type FindItem = { merchantProviders?: string[]; id: string; createdAt: string; sourceUrl: string | null; sourceType: 'instagram' | 'youtube' | 'web' | 'image';
  captureOrigin?: 'camera' | 'gallery' | null;
  privateMedia?: {state:'available';original:string;thumbnail:string} | null;
  contentSourceId: string | null; title: string | null; thumbnailUrl: string | null; outcome: FindOutcome;
  intent: { kind: 'product' | 'place' | 'both' | null; note: string | null; revision: number } };
export type FindCounts = { all: number; processing: number; completed: number; attention: number; saved: number };
export type FindProduct = { distinctInstance?:boolean|null; similarImage?:string; offersPending?:boolean; listingActions?:{verifiedExact?:boolean;variant?:import('../../product-page/domain/types').ProductPageOffer['variant'];id:string;country:string;merchant:string;label:string;qualification:string}[]; privateFinding?:boolean; privateSaved?:boolean; observation?:import('../../product-observation/contract').ProductObservation|null; identityKey: string | null; id: string; title: string; imageUrl: string | null; catalogProductId: string | null; discoveredProductId: string | null;
  discovery?: import('../../shopping/discoveryContract').DiscoveryDestination | null;
  matchKind: 'exact' | 'possible' | 'similar' | 'unable_to_identify'; saved: boolean; removed: boolean };
export type FindPlace = { provider?:string; mapsUrl?:string|null; id: string; name: string; placeId: string | null; resolution: string; locality: string | null; city: string | null; saved: boolean; removed: boolean };
export type FindSavedSuggestion = { sourceProductId: string; candidateKey: string; identityKey: string; title: string; imageUrl: string | null; matchKind: 'similar'; saved: boolean; removed: boolean };
export type FindDetail = FindItem & { noteTarget?:string|null;noteTies?:string[]; savedSuggestions: FindSavedSuggestion[]; products: FindProduct[]; places: FindPlace[] };
export type FindPage = { items: FindItem[]; nextCursor: string | null; counts: FindCounts };
export type FindBatch = { items: FindItem[]; unavailableIds: string[] };
export type FindSavedKind = 'all' | 'product' | 'place';
export type FindSourceSummary = { merchantProviders?:string[]; id: string; createdAt: string; title: string | null; sourceType: FindItem['sourceType'];
  savedProducts: number; savedPlaces: number; youtubeId?: string | null; images: (string | null)[] };
export type FindSourceSummaryPage = { items: FindSourceSummary[]; nextCursor: string | null };
export type FindSourceResult = { kind: 'product'; result: FindProduct | FindSavedSuggestion } | { kind: 'place'; result: FindPlace };
export type FindSourceResultPage = { placePreviews?: import('../../place/PlaceService').PlaceListView; items: FindSourceResult[]; nextCursor: string | null };


export function readFindCounts(value: unknown): FindCounts {
  if (!value || typeof value !== 'object') throw new Error('Find counts unavailable');
  const row = value as FindCounts;
  if (![row.all,row.processing,row.completed,row.attention,row.saved].every(n => Number.isSafeInteger(n) && n >= 0)
    || row.processing+row.completed+row.attention !== row.all || row.saved > row.all) throw new Error('Incompatible Find counts');
  return row;
}

export type PrivateFinding={exact?:boolean;similarImage?:string;merchantProviders?:string[];id:string;addedAt?:string;importId:string|null;title:string;brand:string|null;imageUrl:string|null;sourceType:string;observation:import('../../product-observation/contract').ProductObservation|null};

export type SavedMerchantListing = { verifiedExact?: boolean; id: string; merchant: string; url: string; qualification: string | null };
export type SavedFindingDestinations = { url: string; listings: SavedMerchantListing[] };
