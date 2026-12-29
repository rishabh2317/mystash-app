import { CommonsVenuePhoto } from '../../place/photos/CommonsVenuePhoto';
import { StoredVenuePhoto } from '../../place/photos/StoredVenuePhoto';
import { resolvePublicVenuePhoto } from '../../place/photos/PlacePhotoService';
import { importProviderFetch } from '../../user-import/workContext';
import {readFindMemberships} from '../../user-import/find/membershipQuery';
import {resolveCountryCode} from '../../merchant-pricing/country';
import { SupabaseImportProgressRepository } from '../../user-import/ImportProgressRepository';
import { createReviewAssessment } from '../../user-import/share/assessment';
import type { SearchCandidate } from '../../product-intelligence/domain/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createCartService } from '../../cart/factory';
import { createDiscoveredProductService } from '../../discovered/factory';
import { createProductIntelligence } from '../../product-intelligence/factory';
import { SupabaseUserImportRepository } from '../../user-import/SupabaseUserImportRepository';
import { SupabaseUserRepository } from '../../user/SupabaseUserRepository';
import { SupabaseContentSourceRepository } from '../SupabaseContentSourceRepository';
import { ContentSourceProcessor } from './ContentSourceProcessor';
import { ContentSourceResolutionService } from './ContentSourceResolutionService';
import { createVideoExtractionAdapter } from './videoAdapter';
import { createImageExtractionAdapter } from './imageAdapter';
import { createWebEnrichmentAdapter } from './webAdapter';
import { getEnv } from '../../env';
import { GooglePlacesTextSearchProvider } from '../../place/GooglePlacesTextSearchProvider';
import { PlaceResolver } from '../../place/PlaceResolver';
import { SupabasePlaceRepository } from '../../place/SupabasePlaceRepository';

/**
 * Worker wiring for Phase 4: extraction (Phase 3) plus non-promoting resolve + Bag fan-out.
 * Kept out of createProcessor.ts so Phase 3 source-isolation tests stay valid.
 */
export function createResolvingContentSourceProcessor(
  admin: SupabaseClient,
): ContentSourceProcessor {
  const sources = new SupabaseContentSourceRepository(admin);
  const userImports = new SupabaseUserImportRepository(admin);
  const users = new SupabaseUserRepository(admin);
  const pi = createProductIntelligence(admin, 'content-source', null, 'content-source');
  const reviewEnabled = getEnv('SHARE_SUGGESTIONS_ENABLED') === 'true';
  const collectImages = Boolean(process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS?.trim());
  const observed = new Map<string, SearchCandidate[]>();
  const resolution = pi
    ? new ContentSourceResolutionService(
        sources,
        createDiscoveredProductService(admin),
        {
          resolveForUserImport: (drafts) => pi.resolver.resolveForUserImport(drafts, reviewEnabled || collectImages ? (id, candidates) => {
            if(observed.size>=100){const oldest=observed.keys().next().value;if(oldest)observed.delete(oldest);}
            observed.set(id,reviewEnabled ? candidates : candidates.filter(hit=>hit.displayThumbnail));
          } : undefined),
          getCatalogProduct: (id) => pi.catalog.getById(id),
        },
        userImports,
        createCartService(admin),
        {
          async getCommerceCountry(userId) {
            const user = await users.getById(userId);
            return resolveCountryCode({profile:user?.country,deviceLocale:typeof user?.extensions?.shoppingLocale==='string'?user.extensions.shoppingLocale:user?.language});
          },
        },
        reviewEnabled || collectImages ? createReviewAssessment(admin, observed) : undefined,
      )
    : null;

  const places = new SupabasePlaceRepository(admin);
  const commons = process.env.FIND_PUBLIC_PLACE_IMAGES !== 'false' && process.env.FINOPS_METERING_ENABLED === 'true'
    ? new CommonsVenuePhoto(importProviderFetch) : undefined;
  const venuePhotos = new StoredVenuePhoto(admin);
  return new ContentSourceProcessor({
    enrichPlacePhoto: commons && (async id => {
      const place = await places.findPlaceById(id);
      if (place) await resolvePublicVenuePhoto(id, place, commons, venuePhotos);
    }),
    progress: new SupabaseImportProgressRepository(admin),
    async claimVisualRecovery(sourceId,attemptId,importId) {
      const {data,error}=await admin.rpc('find_claim_visual_recovery',{p_source:sourceId,p_attempt:attemptId,p_import:importId});
      return error || typeof data!=='string' ? null : data;
    },
    async hasPersistedResults(imports) {
      if (!imports.length) return false;
      for (const userId of new Set(imports.map(i=>i.userId))) {
        const ids=imports.filter(i=>i.userId===userId).map(i=>i.id);
        const snapshots=await readFindMemberships(admin,userId,ids);
        if (ids.some(id=>{const m=snapshots.get(id);return !m || m.missingProducts+m.missingPlaces>0 || m.foundProducts+m.foundPlaces+(m.discoveryProducts??0)===0;})) return false;
      }
      return true;
    },
    sources,
    userImports,
    video: createVideoExtractionAdapter(admin),
    image: createImageExtractionAdapter(admin),
    web: createWebEnrichmentAdapter(admin),
    resolution,
    places,
    placeResolver: new PlaceResolver(
      places,
      new GooglePlacesTextSearchProvider({ apiKey: getEnv('GOOGLE_PLACES_API_KEY') }),
    ),
  });
}
