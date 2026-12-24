import { gatherInstagramContext } from './pipeline/instagramContext';
import { canCompleteManually,creatorFailure,scheduleCreatorRefresh } from './pipeline/creatorRecovery';
import { creatorIdentity, creatorProductLinks } from './pipeline/urlCanonicalization';
import { channelIdFromAuthorUrl, instagramAccountId } from './pipeline/sourceCreator';
import { currentOperation, localEvent, linkOperation } from './finops/meter';
import type { SupabaseClient } from '@supabase/supabase-js';
import { extractYouTubeVideoId } from './pipeline/detect';
import { ingestLog } from './pipeline/ingestLog';
import { parseSupportedVideoUrl, unsupportedVideoUrlMessage } from './pipeline/sourceIdentity';
import { externalIdForProductUrl } from './pipeline/productLinkPreview';
import { MerchantEnrichmentService } from './product-intelligence/enrichment/MerchantEnrichmentService';
import { TavilyMerchantExtractor } from './product-intelligence/enrichment/TavilyMerchantExtractor';
import { resolveIngestDrafts } from './product-intelligence';
import { ingestDraftNeedsProductResolve } from './product-intelligence/ingestDraftResolveGate';

import { studioVideo } from './pipeline/studioVideo';
import { publicImageUrl } from './public-stash/publicMedia';

const PIPELINE_VERSION = 'manual_v1';

async function fetchSourceMetadata(platform: string, sourceUrl: string) {
  const encoded = encodeURIComponent(sourceUrl);
  const endpoint = platform === 'youtube'
    ? `https://www.youtube.com/oembed?url=${encoded}&format=json`
    : `https://api.instagram.com/oembed/?url=${encoded}`;
  try {
    const signal = AbortSignal.timeout(4000);
    const response = await fetch(endpoint, { signal, redirect: 'error' });
    if (!response.ok) return undefined;
    const data = await response.json();
    return {
      thumbnail: publicImageUrl(data.thumbnail_url),
      title: typeof data.title === 'string' ? data.title.trim() : undefined,
      providerCreatorName: typeof data.author_name === 'string' ? data.author_name.trim() : undefined,
      providerCreatorId: platform === 'youtube'
        ? channelIdFromAuthorUrl(data.author_url) : instagramAccountId(data.author_id),
    };
  } catch {
    return undefined;
  }
}

export function videoPoster(value: unknown, platform: string) {
  const url = publicImageUrl(value);
  if (!url) return undefined;
  const host = new URL(url).hostname;
  return (platform === 'youtube' ? /\.(ytimg|youtube)\.com$/ : /\.(cdninstagram\.com|fbcdn\.net|instagram\.com)$/).test(host)
    ? url : undefined;
}

export async function studioVideoMetadata(value: unknown) {
  const video = typeof value === 'string' && value.length <= 2048 && studioVideo(value);
  if (!video) return null;
  const { platform, canonicalUrl } = video;
  const id = platform === 'youtube' && extractYouTubeVideoId(canonicalUrl);
  if (platform === 'instagram') {
    const signal = AbortSignal.timeout(4000);
    const context = await gatherInstagramContext(canonicalUrl, {
      fetchImpl: (input, options) => fetch(input, { ...options, signal, redirect: 'error' }),
    }).catch(() => null);
    return {
      title: context?.title.slice(0, 200) || undefined,
      thumbnail: videoPoster(context?.thumbnailUrl, platform),
    };
  }
  const metadata = await fetchSourceMetadata(platform, canonicalUrl);
  return {
    title: metadata?.title?.slice(0, 200) || undefined,
    thumbnail: videoPoster(metadata?.thumbnail, platform) ||
      (id ? 'https://img.youtube.com/vi/' + id + '/hqdefault.jpg' : undefined),
  };
}

export type ManualIngestProductRow = {
  ingest_request_id: string;
  external_id: string;
  name: string;
  price: string;
  currency: string | null;
  image: string | null;
  merchant_url: string | null;
  affiliate_url: string;
  creator_destination: string;
  creator_state?: string;
  brand?: string|null;
  provider: string | null;
  confidence: number | null;
  ai_confidence?: number | null;
  resolution_status?: string | null;
};

export type ManualIngestApiProduct = {
  creatorState?: string;
  id: string;
  name: string;
  price: string;
  currency?: string;
  provider: string;
  affiliateUrl: string;
  image?: string;
  confidence?: number;
  merchantUrl?: string;
  brand?: string | null;
  catalogProductId?: string;
  resolutionStatus?: 'VERIFIED' | 'UNVERIFIED' | 'UNRESOLVED';
};

const TERMINAL_RESOLUTION = new Set(['VERIFIED', 'UNVERIFIED', 'UNRESOLVED']);

export function mapDraftRowToManualApiProduct(r: {
  creator_state?: unknown;
  external_id?: unknown;
  name?: unknown;
  price?: unknown;
  currency?: unknown;
  image?: unknown;
  affiliate_url?: unknown;
  provider?: unknown;
  confidence?: unknown;
  merchant_url?: unknown;
  brand?: unknown;
  catalog_product_id?: unknown;
  resolution_status?: unknown;
}): ManualIngestApiProduct {
  const resolutionRaw = typeof r.resolution_status === 'string' ? r.resolution_status : null;
  const resolutionStatus = resolutionRaw && TERMINAL_RESOLUTION.has(resolutionRaw)
    ? (resolutionRaw as ManualIngestApiProduct['resolutionStatus'])
    : undefined;
  const catalogProductId =
    typeof r.catalog_product_id === 'string' && r.catalog_product_id
      ? r.catalog_product_id
      : undefined;
  const merchantUrl =
    typeof r.merchant_url === 'string' && r.merchant_url.startsWith('http')
      ? r.merchant_url
      : undefined;
  const brand = typeof r.brand === 'string' && r.brand.trim() ? r.brand : undefined;
  return {
    creatorState: typeof r.creator_state==='string'?r.creator_state:undefined,
    id: String(r.external_id ?? ''),
    name: String(r.name ?? ''),
    price: String(r.price ?? '—'),
    currency: (r.currency as string) ?? undefined,
    provider: String(r.provider ?? 'manual'),
    affiliateUrl: String(r.affiliate_url ?? ''),
    image: (r.image as string) ?? undefined,
    confidence: Number(r.confidence) || 1,
    merchantUrl,
    brand: brand ?? null,
    catalogProductId,
    resolutionStatus,
  };
}

type ManualPreview = {
  state?: string;
  destination: string;
  originalKey: string;
  merchantUrl: string;
  title: string;
  price?: string | null;
  currency?: string | null;
  image?: string | null;
  merchant?: string | null;
  brand?: string | null;
};

// Create and append share identity, preview, fallback eligibility and private link capture.
export async function previewManualLinks(
  admin: SupabaseClient,
  links: Map<string, string>,
  urls: string[],
  ingestId: string,
  traceId: string,
  studio: boolean,
  existing: string[] = [],
) {
  const enrichment = new MerchantEnrichmentService(new TavilyMerchantExtractor(admin));
  const results = await Promise.all(
    urls.map(async (url): Promise<ManualPreview | null> => {
      const result = await enrichment.enrich({
        merchantUrl: url,
        ingestId,
        traceId,
        creatorLink: true,
        acceptPartialCache: true,
      });
      const identity = { originalKey: url, destination: links.get(url)! };
      if (result.kind === 'failed') {
        const reason = creatorFailure(result.message);
        ingestLog('warn', 'manual.enrichment_failed', { ingestId, reason, merchant: new URL(url).hostname });
        if (!studio || !(await canCompleteManually(url, result.message))) return null;
        return { ...identity, merchantUrl: url, title: new URL(url).hostname, state: 'pending_' + reason };
      }
      return {
        ...result.metadata,
        ...identity,
        state: studio ? (result.metadata.stale ? 'stale' :
          result.metadata.pageEvidence?.soldOut ? 'sold_out' : 'merchant') : undefined,
      };
    }),
  );
  const seen = new Set(existing.map((url) => creatorIdentity(url).key));
  const okMeta: ManualPreview[] = [],
    failedProductUrls: string[] = [];
  let duplicateCount = 0;
  results.forEach((item, i) => {
    if (!item) {
      failedProductUrls.push(urls[i]!);
      return;
    }
    const key = creatorIdentity(item.merchantUrl).key;
    if (studio && seen.has(key)) {
      duplicateCount++;
      return;
    }
    seen.add(key);
    okMeta.push(item);
  });
  return { okMeta, failedProductUrls, duplicateCount };
}
export function manualDraftRow(ingestId: string, preview: ManualPreview): ManualIngestProductRow {
  return {
    ingest_request_id: ingestId,
    external_id: externalIdForProductUrl(preview.originalKey),
    name: preview.title,
    price: preview.price ?? '—',
    currency: preview.currency ?? null,
    image: preview.image ?? null,
    merchant_url: preview.merchantUrl,
    affiliate_url: '',
    creator_destination: preview.destination,
    creator_state: preview.state,
    brand: preview.brand ?? null,
    provider: 'manual',
    confidence: preview.state?.startsWith('pending_') ? 0 : 1,
    ai_confidence: null,
    resolution_status: 'UNRESOLVED',
  };
}

export async function createManualIngest(
  admin: SupabaseClient,
  params: {
    userId: string;
    sourceUrl: string;
    productUrls: string[];
    traceId: string;
    /** When set, stored on `ingest_requests.video_title` instead of oEmbed title. */
    videoTitleFromClient?: string;
  },
): Promise<{
  ingestId: string;
  sourceUrl: string;
  platform: string;
  videoTitle: string;
  thumbnail?: string;
  stashScore: number;
  products: ManualIngestApiProduct[];
  status: string;
  extractionPending: boolean;
  extractionSource: string;
  extractionDurationMs: number;
  traceId: string;
  extractionStatus: string;
  extractionError: null;
  pipelineMeta: Record<string, unknown> | null;
  failedProductUrls?: string[];
  duplicateCount?: number;
}> {
  const { userId, sourceUrl, productUrls, traceId, videoTitleFromClient } = params;

  const identity = parseSupportedVideoUrl(sourceUrl);
  if (sourceUrl && !identity) {
    throw new Error(unsupportedVideoUrlMessage());
  }
  const platform = identity?.platform ?? 'collection';
  const canonicalUrl = identity?.canonicalUrl ?? 'urn:mystash:collection:' + traceId;
  const links = creatorProductLinks(productUrls);
  const publicUrls = [...links.keys()];

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: existing } = await admin
    .from('ingest_requests')
    .select('id, status')
    .eq('user_id', userId)
    .in('source_url', [...new Set([canonicalUrl, sourceUrl].filter(Boolean))])
    .in('status', ['draft', 'processing', 'ready_for_review', 'review_required'])
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing?.id && existing.status !== 'processing') {
    await linkOperation(existing.id);
    await localEvent('manual_cache',{hit:1});
    ingestLog('info', 'manual.duplicate_reuse', { ingestId: existing.id, userId });
    const { data: rows } = await admin
      .from('ingest_draft_products')
      .select('external_id, name, price, currency, image, affiliate_url, provider, confidence')
      .eq('ingest_request_id', existing.id);
    const { data: ir } = await admin
      .from('ingest_requests')
      .select('source_url, platform, video_title, thumbnail, stash_score, status')
      .eq('id', existing.id)
      .maybeSingle();
    return {
      ingestId: existing.id,
      sourceUrl: (ir?.source_url as string) ?? canonicalUrl,
      platform: (ir?.platform as string) ?? platform,
      videoTitle: (ir?.video_title as string) ?? 'Draft',
      thumbnail: (ir?.thumbnail as string) ?? undefined,
      stashScore: Number(ir?.stash_score) || 4.5,
      products: (rows ?? []).map((r) => ({
        id: String(r.external_id),
        name: String(r.name),
        price: String(r.price),
        currency: (r.currency as string) ?? undefined,
        provider: String(r.provider ?? 'manual'),
        affiliateUrl: String(r.affiliate_url ?? ''),
        image: (r.image as string) ?? undefined,
        confidence: Number(r.confidence) || 1,
      })),
      status: String(ir?.status ?? 'ready_for_review'),
      extractionPending: false,
      extractionSource: 'manual',
      extractionDurationMs: 0,
      traceId,
      extractionStatus: 'ok',
      extractionError: null,
      pipelineMeta: { contextSources: ['manual_links'], reused: true },
    };
  }

  const {okMeta,failedProductUrls,duplicateCount}=await previewManualLinks(admin,links,publicUrls,traceId,traceId,platform==='collection');
  if (okMeta.length === 0) {
    throw new Error(
      `Could not extract product details from the provided link${productUrls.length > 1 ? 's' : ''}. Check that each URL is a public product page.`,
    );
  }

  const ytId = platform === 'youtube' ? extractYouTubeVideoId(canonicalUrl) : null;
  const thumbnail =
    platform === 'youtube' && ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : null;

  const customTitle = videoTitleFromClient?.trim();
  const metadata = identity ? await fetchSourceMetadata(platform, canonicalUrl) : undefined;
  const videoTitle = customTitle?.slice(0, 200) || metadata?.title ||
    (identity ? (platform === 'youtube' ? 'YouTube Short' : 'Instagram Reel') : 'My collection');

  const { data: ingestRow, error: insErr } = await admin
    .from('ingest_requests')
    .insert({
      ...(currentOperation()?.action === 'manual' ? {id:currentOperation()!.id} : {}),
      user_id: userId,
      source_url: canonicalUrl,
      platform,
      status: 'draft',
      stash_score: 4.5,
      video_title: videoTitle,
      thumbnail,
    })
    .select('id')
    .single();

  if (insErr || !ingestRow) {
    throw new Error(insErr?.message ?? 'Could not create ingest request');
  }

  const ingestId = ingestRow.id as string;

  const { ensureCollectionForIngest, syncCollectionFromIngestDrafts } = await import(
    './collection/ingestBridge'
  );
  const collectionId = await ensureCollectionForIngest(admin, {
    user: { id: userId },
    ingestId,
    sourceUrl: canonicalUrl,
    platform,
    title: videoTitle,
    thumbnailUrl: thumbnail,
    providerCreatorId: metadata?.providerCreatorId,
    providerCreatorName: metadata?.providerCreatorName,
    originType: 'manual_curation',
    qualityScore: 4.5,
    startProcessing: false,
  });

  const draftRows: ManualIngestProductRow[] = [];
  const apiProducts: ManualIngestApiProduct[] = [];

  for (const preview of okMeta) {
    draftRows.push(manualDraftRow(ingestId,preview));

    apiProducts.push({
      creatorState: preview.state,
      id: draftRows[draftRows.length - 1]!.external_id,
      name: preview.title,
      price: preview.price ?? '—',
      currency: preview.currency ?? undefined,
      provider: preview.merchant || 'manual',
      affiliateUrl: '',
      image: preview.image ?? undefined,
      confidence: 1,
      merchantUrl: preview.merchantUrl,
      brand: preview.brand ?? null,
    });
  }

  if (draftRows.length > 0) {
    const { error: insErr } = await admin.from('ingest_draft_products').insert(draftRows);
    if (insErr) {
      ingestLog('error', 'manual.draft_products_insert_failed', {
        ingestId,
        message: insErr.message,
        code: insErr.code,
      });
      throw new Error(`Could not save draft products: ${insErr.message}`);
    }
  }

  try {
    await resolveIngestDrafts(admin, ingestId, traceId, { creatorSuppliedUrl: true });
    const { data: resolved } = await admin
      .from('ingest_draft_products')
      .select(
        'external_id, name, price, currency, image, affiliate_url, provider, confidence, merchant_url, brand, catalog_product_id, resolution_status, creator_state',
      )
      .eq('ingest_request_id', ingestId);
    if (resolved?.length) {
      apiProducts.length = 0;
      for (const r of resolved) {
        apiProducts.push(mapDraftRowToManualApiProduct(r));
      }
    }
  } catch (e) {
    ingestLog('warn', 'manual.product_intelligence_failed', {
      ingestId,
      message: (e as Error).message?.slice(0, 160),
    });
  }

  await scheduleCreatorRefresh(admin,ingestId,traceId,draftRows);
  await admin.from('ingest_extractions').insert({
    ingest_request_id: ingestId,
    payload: {
      model: 'manualProductLinks',
      count: draftRows.length,
      extractionSource: 'manual',
      extractionStatus: 'ok',
      extractionError: null,
      pipelineMeta: {
        priceAgent: 'link_preview',
        contextSources: ['og_meta', 'json_ld'],
        productIntelligence: true,
      },
      durationMs: 0,
      traceId,
      pipelineVersion: PIPELINE_VERSION,
    },
  });

  try {
    await syncCollectionFromIngestDrafts(admin, {
      ingestId,
      collectionId,
      status: draftRows.length > 0 ? 'ready_for_review' : 'review_required',
      title: videoTitle,
      thumbnailUrl: thumbnail,
    });
    await admin
      .from('ingest_requests')
      .update({
        status: draftRows.length > 0 ? 'ready_for_review' : 'review_required',
        updated_at: new Date().toISOString(),
      })
      .eq('id', ingestId);
  } catch (e) {
    ingestLog('warn', 'manual.collection_sync_failed', {
      ingestId,
      collectionId,
      message: (e as Error).message?.slice(0, 160),
    });
  }

  return {
    ingestId,
    sourceUrl: canonicalUrl,
    platform,
    videoTitle,
    thumbnail: thumbnail ?? undefined,
    stashScore: 4.5,
    products: apiProducts,
    status: draftRows.length > 0 ? 'ready_for_review' : 'review_required',
    extractionPending: false,
    extractionSource: 'manual',
    extractionDurationMs: 0,
    traceId,
    extractionStatus: 'ok',
    extractionError: null,
    pipelineMeta: {
      transcriptAgent: 'not_applicable',
      contextSources: ['manual_links'],
      priceAgent: 'link_preview',
      failedProductUrls,
    },
    duplicateCount: duplicateCount + productUrls.length - links.size,
    failedProductUrls: failedProductUrls.map(url => links.get(url)!),
  };
}

/** Hydration recovery: re-run PI only for drafts that are not already terminal. */
export async function retryUnresolvedIngestDrafts(
  admin: SupabaseClient,
  ingestId: string,
): Promise<{ ranResolver: boolean }> {
  const { data: rows } = await admin
    .from('ingest_draft_products')
    .select('catalog_product_id, resolution_status, provider')
    .eq('ingest_request_id', ingestId);
  const needsResolve = (rows ?? []).some((r) =>
    ingestDraftNeedsProductResolve({
      catalogProductId: (r.catalog_product_id as string) ?? null,
      resolutionStatus: (r.resolution_status as string) ?? null,
    }),
  );
  if (!needsResolve) {
    return { ranResolver: false };
  }

  await resolveIngestDrafts(admin, ingestId, ingestId, {
    onlyUnresolved: true,
    // Per-row provider === 'manual' gates creator-supplied URL inside resolveIngestDrafts.
    // Do not broadcast creatorSuppliedUrl:true across AI drafts.
  });

  const { data: ingest } = await admin
    .from('ingest_requests')
    .select('collection_id, video_title, thumbnail')
    .eq('id', ingestId)
    .maybeSingle();
  const collectionId = (ingest?.collection_id as string | null) ?? null;
  if (collectionId) {
    try {
      const { syncCollectionFromIngestDrafts } = await import('./collection/ingestBridge');
      await syncCollectionFromIngestDrafts(admin, {
        ingestId,
        collectionId,
        status: 'ready_for_review',
        title: (ingest?.video_title as string) ?? null,
        thumbnailUrl: (ingest?.thumbnail as string) ?? null,
      });
    } catch (e) {
      ingestLog('warn', 'manual.retry_collection_sync_failed', {
        ingestId,
        collectionId,
        message: (e as Error).message?.slice(0, 160),
      });
    }
  }
  return { ranResolver: true };
}
