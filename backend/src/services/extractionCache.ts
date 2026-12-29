import { localEvent } from '../finops/meter';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildCacheKey, getPipelineConfig } from '../config/pipelineConfig';
import type { ProductCandidate } from '../domain/types';
import type { ExtractedPlaceMention } from '../place/parseReasonerPayload';

export type CachedExtractionPayload = {
  coverage?: import('../stages/findVideoPolicy').VideoCoverage;
  products: ProductCandidate[];
  places?: ExtractedPlaceMention[];
  finalStage: string;
  status: 'ready_for_review' | 'review_required';
  youtubeMetadata?: {
    title: string;
    description: string;
    descriptionSource: string;
    creator: string;
    providerCreatorId?: string;
    thumbnailUrl: string | null;
  };
};

export const USER_IMPORT_EXTRACTION_CACHE_SCOPE = 'user-import';

export async function getVideoExtractionCache(
  admin: SupabaseClient,
  params: { platform: string; externalVideoId: string; scope?: string },
): Promise<{ cacheKey: string; payload: CachedExtractionPayload } | null> {
  const cacheKey = buildCacheKey(params);
  const { data, error } = await admin
    .from('video_extraction_cache')
    .select('cache_key, payload')
    .eq('cache_key', cacheKey)
    .maybeSingle();
  await localEvent('extraction_cache',{hit:data?.payload ? 1 : 0, read_error:error ? 1 : 0});
  if (error || !data?.payload) return null;
  return { cacheKey, payload: data.payload as CachedExtractionPayload };
}

export async function setVideoExtractionCache(
  admin: SupabaseClient,
  params: {
    platform: string;
    externalVideoId: string;
    products: ProductCandidate[];
    places?: ExtractedPlaceMention[];
    finalStage: string;
    status: 'ready_for_review' | 'review_required';
    coverage?: CachedExtractionPayload['coverage'];
    youtubeMetadata?: CachedExtractionPayload['youtubeMetadata'];
    scope?: string;
  },
): Promise<string> {
  const cacheKey = buildCacheKey(params);
  const cfg = getPipelineConfig();
  const result = await admin.from('video_extraction_cache').upsert(
    {
      cache_key: cacheKey,
      platform: params.platform,
      external_video_id: params.externalVideoId,
      pipeline_version: cfg.pipelineVersion,
      provider_version: cfg.providerVersion,
      payload: {
        ...(params.coverage ? {coverage:params.coverage} : {}),
        products: params.products,
        places: params.places,
        finalStage: params.finalStage,
        status: params.status,
        youtubeMetadata: params.youtubeMetadata,
      },
      product_count: params.products.length,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'cache_key' },
  );
  if (params.coverage?.version === 'v2' && result?.error) throw Error('Find cache write failed');
  return cacheKey;
}
