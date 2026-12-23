import { groundVisualPlaces } from '../media/visualPlaceEvidence';
import { findVideoRecovery } from '../providers/video/geminiFindVideo';
import { YoutubeEvidenceExhausted } from '../providers/video/VideoProvider';
import { YoutubeRateLimited } from '../providers/video/youtubeCooldown';
import type { ReasonerProvider } from '../providers/reasoner/ReasonerProvider';
import type { VideoProvider } from '../providers/video/VideoProvider';
import type { MediaUnderstandingProvider } from '../media/MediaUnderstandingProvider';
import { abortImportOperation, assertImportWorkActive } from '../user-import/workContext';
import { placeHypothesisKey } from '../place/domain/hypothesisKey';
import type { SupabaseClient } from '@supabase/supabase-js';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getPipelineConfig } from '../config/pipelineConfig';
import { ContextBuilder } from '../context/ContextBuilder';
import type {
  CaptionCue,
  CaptionSource,
  FrameRef,
  MediaUnderstandingResult,
  MultimodalContext,
  ProductCandidate,
  ProductEvidence,
} from '../domain/types';
import { CompositeMediaUnderstanding } from '../media/CompositeMediaUnderstanding';
import {
  extractAdaptiveFrames,
  extractFramesAtTimestamps,
  planStage3Timestamps,
  probeDurationMs,
} from '../media/FrameExtractor';
import { uploadFramesToStorage } from '../media/frameStorage';
import { mergeMediaUnderstanding } from '../media/mergeMediaUnderstanding';
import { GoogleVisionLogoProvider } from '../providers/logo/GoogleVisionLogoProvider';
import { GoogleVisionOcrProvider } from '../providers/ocr/GoogleVisionOcrProvider';
import { OpenAiReasonerProvider } from '../providers/reasoner/OpenAiReasonerProvider';
import { OpenAiSceneProvider } from '../providers/scene/OpenAiSceneProvider';
import { OpenAiVisionProvider } from '../providers/vision/OpenAiVisionProvider';
import { YtDlpVideoProvider, probeYtDlpJson } from '../providers/video/YtDlpVideoProvider';
import { ProductRanker } from '../products/ProductRanker';
import { ProductValidator } from '../products/ProductValidator';
import { gatherInstagramContext } from '../pipeline/instagramContext';
import { gatherYoutubeContext } from '../pipeline/youtubeContext';
import { USER_IMPORT_EXTRACTION_CACHE_SCOPE, getVideoExtractionCache, setVideoExtractionCache } from '../services/extractionCache';
import type { ExtractedPlaceMention } from '../place/parseReasonerPayload';
import { emitPipelineEvent } from '../services/observability';
import { discoveryStageDecision, needsStage2Enrichment } from './gate';
import { FIND_EVIDENCE_VERSION, textSettlesFindProducts, groundPlaceLocality, prepareFindHypotheses, retainFindHypotheses } from './findEvidence';

export type VideoSourceMetadata = {
  title: string;
  description: string;
  descriptionSource: string;
  creator: string;
  thumbnailUrl: string | null;
};

export type ProgressiveEvidence = {
  products: ProductCandidate[];
  places: ExtractedPlaceMention[];
  earlyPlaces?: ExtractedPlaceMention[];
  finalStage: string;
  cacheHit: boolean;
  productsSettled: boolean;
  placesSettled: boolean;
  finalEvidence: boolean;
  productsIncomplete?: boolean;
};

/** Recorded-response replay ports. Defaults are exactly the production providers. */
export type ProgressiveExtractRuntime = {
  context?: () => Promise<VideoSourceMetadata & { transcript: string; cues?: CaptionCue[] }>;
  reasoner?: ReasonerProvider;
  video?: VideoProvider;
  media?: MediaUnderstandingProvider;
  readCache?: typeof getVideoExtractionCache;
  writeCache?: typeof setVideoExtractionCache;
  adaptiveFrames?: typeof extractAdaptiveFrames;
  moreFrames?: typeof extractFramesAtTimestamps;
  upload?: typeof uploadFramesToStorage;
  videoRecovery?: typeof findVideoRecovery;
  workDir?: () => Promise<string>;
};

export type ProgressiveExtractInput = {
  branches?:import('../user-import/share/branchScope').BranchScope;
  requestVisualRecovery?: () => Promise<boolean>;
  onEvidence?: (snapshot: ProgressiveEvidence) => void;
  admin: SupabaseClient;
  sourceUrl: string;
  platform: string;
  externalVideoId: string;
  /** Log / reasoner correlation — contentSourceId or ingestRequestId. Not a user id. */
  correlationId: string;
  traceId: string;
  /** Separates user-import cache rows from creator ingest rows. */
  cacheScope?: string;
};

export type ProgressiveExtractResult =
  | {
      kind: 'ok';
      youtubeRetryAt?: number;
      youtubeEvidenceExhausted?: boolean;
      productsIncomplete?: boolean;
      products: ProductCandidate[];
      places: ExtractedPlaceMention[];
      status: 'ready_for_review' | 'review_required' | 'cached';
      finalStage: string;
      cacheHit: boolean;
      metadata: VideoSourceMetadata;
      durationMs: number;
    }
  | {
      kind: 'source_unavailable';
      errorCode: string;
      errorMessage: string;
      availability: 'unavailable' | 'restricted';
      title: string | null;
      durationMs: number;
    };

async function reasonValidateRank(
  admin: SupabaseClient,
  ctx: MultimodalContext,
  correlationId: string,
  traceId: string,
  stageTag: 's1' | 's2' | 's3',
  includePlaces: boolean,
  provider?: ReasonerProvider,
): Promise<{ products: ProductCandidate[]; places: ExtractedPlaceMention[] }> {
  const reasoner = provider ?? new OpenAiReasonerProvider(admin);
  const validator = new ProductValidator();
  const ranker = new ProductRanker();
  const reasoned = await abortImportOperation(reasoner.reason({
    context: ctx,
    ingestId: correlationId,
    traceId,
    includePlaces,
  }));
  emitPipelineEvent('reasoning.complete', {
    ingestId: correlationId,
    traceId,
    rawCount: reasoned.products.length,
    stage: stageTag,
    durationMs: reasoned.meta.durationMs,
    provider: reasoned.meta.provider,
    ...(includePlaces ? { evidenceVersion: FIND_EVIDENCE_VERSION, model: reasoned.meta.model, promptTokens: reasoned.meta.tokenUsage?.promptTokens, completionTokens: reasoned.meta.tokenUsage?.completionTokens } : {}),
  });
  const hypotheses = includePlaces ? prepareFindHypotheses(reasoned.products, ctx, stageTag) : reasoned.products;
  const validated = validator.validate(hypotheses, { distinguishModels: includePlaces });
  if (includePlaces) emitPipelineEvent('validate.complete', { ingestId: correlationId, traceId, stage: stageTag,
    evidenceVersion: FIND_EVIDENCE_VERSION, rawCount: hypotheses.length, retainedCount: validated.length,
    possibleCount: validated.filter(p => typeof p.evidence !== 'string' && p.evidence.identification?.kind === 'possible').length,
    rejectedCount: reasoned.products.length - validated.length,
    rejectionReasons: JSON.stringify({ unsupportedEvidence: reasoned.products.length - hypotheses.length, validation: hypotheses.length - validated.length }) });
  const ranked = ranker.rank(validated, ctx);
  emitPipelineEvent('rank.complete', { ingestId: correlationId, traceId, count: ranked.length });
  return { products: ranked, places: includePlaces ? groundVisualPlaces(groundPlaceLocality(reasoned.places ?? [],
    [ctx.metadata.title, ctx.metadata.description, ctx.transcript.text].filter(Boolean).join('\n')), ctx.media,
    [ctx.metadata.title, ctx.metadata.description, ctx.transcript.text].filter(Boolean).join('\n')) : [] };
}

function enrichEvidence(products: ProductCandidate[], frames: FrameRef[], explicitOnly = false): ProductCandidate[] {
  if (frames.length === 0) return products;
  const byIndex = new Map(frames.map((f) => [f.index, f]));
  return products.map((p) => {
    const base: ProductEvidence =
      typeof p.evidence === 'string'
        ? {
            summary: p.evidence,
            frames: frames.slice(0, 3).map((f) => ({
              frameIndex: f.index,
              timestampMs: f.timestampMs,
              storagePath: f.storagePath,
            })),
            frameCount: Math.min(3, frames.length),
            logoHits: [],
            transcriptMentions: false,
            ocrMentions: false,
          }
        : { ...p.evidence };
    let srcFrames =
      base.frames.length > 0
        ? base.frames
        : (explicitOnly ? [] : frames.slice(0, 3)).map((f) => ({
            frameIndex: f.index,
            timestampMs: f.timestampMs,
            storagePath: f.storagePath,
          }));
    if (explicitOnly) srcFrames = srcFrames.filter(fr => byIndex.has(fr.frameIndex)).map(fr => ({ ...fr, timestampMs: byIndex.get(fr.frameIndex)!.timestampMs }));
    return {
      ...p,
      evidence: {
        ...base,
        frames: srcFrames.map((fr) => ({
          ...fr,
          storagePath: fr.storagePath || byIndex.get(fr.frameIndex)?.storagePath,
        })),
        frameCount: explicitOnly ? srcFrames.length : base.frameCount || srcFrames.length,
      },
    };
  });
}

/**
 * Shared progressive extraction used by creator ingest and content-source processing.
 * Returns product candidates and optional user-import places; callers persist entities.
 * Never writes Catalog, ingest-draft, or Bag rows.
 */
export async function runProgressiveExtract(
  params: ProgressiveExtractInput,
  runtime: ProgressiveExtractRuntime = {},
): Promise<ProgressiveExtractResult> {
  const tAll = performance.now();
  const { admin, sourceUrl, platform, externalVideoId, correlationId, traceId } = params;
  const cfg = getPipelineConfig();
  const builder = new ContextBuilder();

  const branch = params.branches && params.cacheScope===USER_IMPORT_EXTRACTION_CACHE_SCOPE
    ? !params.branches.products?'places':!params.branches.places?'products':null : null;
  const cacheScope=branch?`${params.cacheScope}-${branch}`:params.cacheScope;
  const readCache=runtime.readCache ?? getVideoExtractionCache;
  const hit = await readCache(admin, {
    platform,
    externalVideoId,
    scope: params.cacheScope,
  }) ?? (branch ? await readCache(admin,{platform,externalVideoId,scope:cacheScope}) : null);
  if (hit) {
    emitPipelineEvent('cache.hit', { ingestId: correlationId, cacheKey: hit.cacheKey });
    const meta = hit.payload.youtubeMetadata;
    return {
      kind: 'ok',
      products: hit.payload.products,
      places: hit.payload.places ?? [],
      status: 'cached',
      finalStage: 'cache',
      cacheHit: true,
      metadata: {
        title: meta?.title ?? '',
        description: meta?.description ?? '',
        descriptionSource: meta?.descriptionSource ?? 'cache',
        creator: meta?.creator ?? '',
        thumbnailUrl: meta?.thumbnailUrl ?? null,
      },
      durationMs: Math.round(performance.now() - tAll),
    };
  }
  emitPipelineEvent('cache.miss', { ingestId: correlationId, platform, externalVideoId });

  let title = '';
  let creator = '';
  let description = '';
  let descriptionSource = 'none';
  let thumbnailUrl: string | null = null;
  const includePlaces = params.cacheScope === USER_IMPORT_EXTRACTION_CACHE_SCOPE;
  let directVideoAllowed = true;
  let cues: CaptionCue[] | undefined;
  let captionSource: CaptionSource | undefined;
  let transcript = '';

  if (runtime.context) {
    const pack = await runtime.context();
    ({ title, creator, description, descriptionSource, thumbnailUrl, transcript, cues } = pack);
  } else if (platform === 'youtube') {
    const pack = await gatherYoutubeContext(externalVideoId, {
      ingestId: correlationId,
      traceId,
    });
    directVideoAllowed = pack.publicBotChallenge === true || !['AGE_CHECK_REQUIRED','CONTENT_CHECK_REQUIRED','UNPLAYABLE','ERROR','LOGIN_REQUIRED'].includes(pack.playabilityStatus ?? '');
    if (pack.sourceBlock) {
      return {
        kind: 'source_unavailable',
        errorCode: pack.sourceBlock.code,
        errorMessage: pack.sourceBlock.message,
        availability: pack.sourceBlock.availability,
        title: pack.title || null,
        durationMs: Math.round(performance.now() - tAll),
      };
    }
    title = pack.title || title;
    creator = pack.authorName;
    description = pack.description;
    descriptionSource = pack.descriptionSource;
    thumbnailUrl = pack.thumbnailUrl ?? thumbnailUrl;
    transcript = pack.transcript;
    cues = pack.cues;
    captionSource = pack.captionSource;
  } else if (platform === 'instagram') {
    const pack = await gatherInstagramContext(sourceUrl, {
      ingestId: correlationId,
      traceId,
      probe: probeYtDlpJson,
    });
    if (pack.availability !== 'available') {
      return {
        kind: 'source_unavailable',
        errorCode: pack.errorCode ?? 'SOURCE_UNAVAILABLE',
        errorMessage:
          pack.errorMessage ??
          'This Instagram Reel could not be loaded. It may be private or restricted.',
        availability: pack.availability,
        title: pack.title || null,
        durationMs: Math.round(performance.now() - tAll),
      };
    }
    title = pack.title || title;
    creator = pack.authorName || creator;
    description = pack.description || description;
    descriptionSource = pack.sources.includes('yt-dlp-json')
      ? 'instagram_caption'
      : pack.sources.includes('oembed')
        ? 'instagram_oembed'
        : descriptionSource;
    thumbnailUrl = pack.thumbnailUrl ?? thumbnailUrl;
    transcript = includePlaces ? '' : pack.description;
  }

  let ctx = builder.build({
    platform,
    externalVideoId,
    sourceUrl,
    metadata: { title, creator, description, thumbnailUrl },
    transcriptText: transcript, cues, captionSource,
    media: null,
  });

  let reasoned = await reasonValidateRank(admin, ctx, correlationId, traceId, 's1', includePlaces, runtime.reasoner);
  let products = reasoned.products;
  let places = reasoned.places;
  const textEvidence=[title,description,transcript].join('\n');
  function decideCoverage() {
    const evidenceText = [textEvidence, ...(ctx.media?.ocr ?? []).map(line => line.text)].join(' ');
    const shared = discoveryStageDecision(products, places, evidenceText);
    const result = branch === 'products'
      ? {...shared, earlyPlaces: [], placesSettled: true, needsSharedEnrichment: !shared.productsSettled}
      : shared;
    if (branch==='places') return {...result,productsSettled:true,needsSharedEnrichment:!result.placesSettled,
      productGate:{...result.productGate,pass:true}};
    if (!includePlaces || !result.productsSettled) return result;

    const underThreshold = products.some(p => p.confidence < cfg.stagePassConfidence);
    const unresolved = products.length > 1 && products.some(p => typeof p.evidence === 'object' &&
      p.evidence.identification?.kind === 'possible' && !p.evidence.videoIdentityEvidence);
    const missed = ctx.media?.objects.some(object => object.confidence >= cfg.stagePassConfidence &&
      !/^(person|man|woman|people|boy|girl)$/i.test(object.label) &&
      (object.attributes?.visibleIdentifier || object.attributes?.brandText ||
       (object.bbox && object.bbox.w * object.bbox.h >= 0.12)) &&
      !products.some(p => typeof p.evidence === 'object' && p.evidence.attributes?.some(attribute =>
        attribute.attribute === 'type' && attribute.value === object.label && attribute.frameIndex === object.frameIndex)));
    const missingTextIdentity = !ctx.media && !textSettlesFindProducts(products,textEvidence);
    if (!(underThreshold || unresolved || missed || missingTextIdentity)) return result;
    const reason = missed ? 'uncovered_object' : 'incomplete_product_evidence';
    return {...result, productGate:{...result.productGate, pass:false, reason}, productsSettled:false,
      needsSharedEnrichment:true, reason};
  }
  let decision = decideCoverage();
  let gate = decision.productGate;
  let enrichmentFailed = false;
  let youtubeEvidenceExhausted = false;
  let youtubeRetryAt: number | undefined;
  const retainedPlaces = new Map<string, ExtractedPlaceMention>();
  const publish = (stage: string, finalEvidence = false) => {
    if (!includePlaces) return;
    assertImportWorkActive();
    decision = decideCoverage();
    gate = decision.productGate;
    for (const place of decision.earlyPlaces) retainedPlaces.set(placeHypothesisKey({ extractedName: place.name, ...place }), place);
    params.onEvidence?.({ products, places, earlyPlaces: decision.earlyPlaces,
      finalStage: stage, cacheHit: false, productsSettled: decision.productsSettled || (finalEvidence && !enrichmentFailed),
      productsIncomplete: finalEvidence && enrichmentFailed && !decision.productGate.pass, placesSettled: decision.placesSettled || finalEvidence, finalEvidence });
  };
  publish('stage1');
  emitPipelineEvent('stage.gate', { ingestId: correlationId, stage: 1, ...gate });

  let finalStage = 'stage1';
  let media: MediaUnderstandingResult | null = null;
  let frames: FrameRef[] = [];
  let workDir: string | null = null;
  let videoLocal: string | null = null;
  let durationMs = 0;
  let suggestedTimes: number[] = [];

  const composite = new CompositeMediaUnderstanding(
    new OpenAiVisionProvider(admin, includePlaces),
    new GoogleVisionOcrProvider(),
    new GoogleVisionLogoProvider(),
    new OpenAiSceneProvider(admin),
    includePlaces ? 2 : 0,
  );
  const mu = runtime.media ?? composite;
  const videoProvider = runtime.video ?? new YtDlpVideoProvider();

  try {
    const normalVisualPass = needsStage2Enrichment({
        stage1Pass: includePlaces ? !decision.needsSharedEnrichment : gate.pass,
        transcriptAvailable: ctx.transcript.available,
        transcriptLength: ctx.transcript.length,
      });
    const recovery = !normalVisualPass && includePlaces && decision.productsSettled && await params.requestVisualRecovery?.();
    if (normalVisualPass || recovery) {
      try {
        workDir = await (runtime.workDir ? runtime.workDir() : fs.mkdtemp(path.join(os.tmpdir(), 'mystash-extract-')));
        const recover = includePlaces && platform === 'youtube'
          ? (runtime.videoRecovery ?? findVideoRecovery)(admin, correlationId, externalVideoId,
              params.branches ?? { products:true, places:true }, directVideoAllowed, [title,description.slice(0,600),transcript.slice(0,400)].filter(Boolean).join('\n'))
          : undefined;
        const download = () => videoProvider.download(sourceUrl, workDir!, {singleAttempt:!!recover});
        const result = recover ? await recover(download) : {downloaded:await download()};
        if (result.visual) {
          assertImportWorkActive();
          products = retainFindHypotheses(products, result.visual.products, textEvidence);
          places = [...places, ...result.visual.places];
          finalStage = 'gemini_youtube';
          publish(finalStage);
        } else {
          const downloaded = result.downloaded;
          videoLocal = downloaded.localPath;
          durationMs = downloaded.durationMs || (await probeDurationMs(videoLocal));
          const extracted = await (runtime.adaptiveFrames ?? extractAdaptiveFrames)({
            videoPath: videoLocal,
            outDir: path.join(workDir, 'frames_s2'),
            scanShots: includePlaces,
            ingestId: correlationId,
          });
          frames = extracted.frames;
          suggestedTimes = extracted.suggestedTimes ?? [];
          durationMs = extracted.durationMs || durationMs;
          const uploaded = await (runtime.upload ?? uploadFramesToStorage)(admin, {
            ingestId: correlationId,
            stage: 'stage2',
            frames,
          });
          frames = uploaded.frames;
          media = await abortImportOperation(mu.analyze({ frames, ingestId: correlationId, traceId }));
          ctx = builder.build({
            platform,
            externalVideoId,
            sourceUrl,
            metadata: ctx.metadata,
            transcriptText: transcript, cues, captionSource,
            media,
          });
          reasoned = await reasonValidateRank(admin, ctx, correlationId, traceId, 's2', includePlaces, runtime.reasoner);
          products = includePlaces ? retainFindHypotheses(products, reasoned.products, textEvidence) : reasoned.products;
          places = reasoned.places;
          gate = discoveryStageDecision(products, places, [title, description, transcript].join(' ')).productGate;
          enrichmentFailed = !frames.length || Boolean(media?.providerMeta.failed?.length);
          finalStage = 'stage2';
          publish(finalStage);
          emitPipelineEvent('stage.gate', { ingestId: correlationId, stage: 2, ...gate });
        }
      } catch (e) {
        assertImportWorkActive();
        youtubeEvidenceExhausted = e instanceof YoutubeEvidenceExhausted;
        if (e instanceof YoutubeRateLimited) youtubeRetryAt = e.retryAt;
        enrichmentFailed = true;
        emitPipelineEvent('stage.gate', {
          ingestId: correlationId,
          stage: 2,
          ...(youtubeRetryAt ? { reason: 'youtube_rate_limited', retryAt: youtubeRetryAt } : {}),
          pass: false,
          error: (e as Error).message?.slice(0, 200),
        });
        gate = { pass: false, productCount: products.length, maxConfidence: 0, reason: 'stage2_error' };
      }
    }

    if (!recovery && (includePlaces ? decision.needsSharedEnrichment : !gate.pass) && videoLocal) {
      try {
        const maxTotal = cfg.stage3MaxFrames;
        const missingTs = planStage3Timestamps(durationMs || 15_000, frames, maxTotal, suggestedTimes);
        let newFrames: FrameRef[] = [];
        if (missingTs.length > 0 && workDir) {
          const more = await (runtime.moreFrames ?? extractFramesAtTimestamps)({
            videoPath: videoLocal,
            timestampsMs: missingTs,
            outDir: path.join(workDir, 'frames_s3'),
            ingestId: correlationId,
          });
          const offset = frames.reduce((max, frame) => Math.max(max, frame.index), -1) + 1;
          const remapped = more.map((f, i) => ({ ...f, index: offset + i }));
          const uploaded = await (runtime.upload ?? uploadFramesToStorage)(admin, {
            ingestId: correlationId,
            stage: 'stage3',
            frames: remapped,
          });
          newFrames = uploaded.frames;
          frames = [...frames, ...newFrames];
        }
        if (!newFrames.length && missingTs.length) enrichmentFailed = true;
        if (newFrames.length > 0) {
          const incremental = await abortImportOperation(mu.analyze({
            frames: newFrames,
            ingestId: correlationId,
            traceId,
          }));
          media = mergeMediaUnderstanding(media, incremental);
          ctx = builder.build({
            platform,
            externalVideoId,
            sourceUrl,
            metadata: ctx.metadata,
            transcriptText: transcript, cues, captionSource,
            media,
          });
          reasoned = await reasonValidateRank(admin, ctx, correlationId, traceId, 's3', includePlaces, runtime.reasoner);
          products = includePlaces ? retainFindHypotheses(products, reasoned.products, textEvidence) : reasoned.products;
          places = reasoned.places;
          gate = discoveryStageDecision(products, places, [title, description, transcript].join(' ')).productGate;
          enrichmentFailed = !frames.length || Boolean(media?.providerMeta.failed?.length);
          finalStage = 'stage3';
          publish(finalStage);
          emitPipelineEvent('stage.gate', { ingestId: correlationId, stage: 3, ...gate });
        }
      } catch (e) {
        enrichmentFailed = true;
        emitPipelineEvent('stage.gate', {
          ingestId: correlationId,
          stage: 3,
          pass: false,
          error: (e as Error).message?.slice(0, 200),
        });
      }
    }

    products = enrichEvidence(products, frames, includePlaces);
    // Preserve only early text-grounded mentions, plus the final unchanged reasoner output.
    if (includePlaces) {
      for (const place of places) retainedPlaces.set(placeHypothesisKey({ extractedName: place.name, ...place }), place);
      places = [...retainedPlaces.values()];
      publish(finalStage, true);
    }
    const status: 'ready_for_review' | 'review_required' =
      products.length > 0 ? 'ready_for_review' : 'review_required';

    const productsIncomplete = includePlaces && enrichmentFailed && !gate.pass;
    const missingModality = media?.providerMeta.calls?.some(call => call.outcome === 'disabled');
    const cacheable = !includePlaces || (!enrichmentFailed && (products.length > 0 || !missingModality));
    if (cacheable && finalStage !== 'gemini_youtube') await (runtime.writeCache ?? setVideoExtractionCache)(admin, {
      platform,
      externalVideoId,
      products,
      places: includePlaces ? places : [],
      finalStage,
      status,
      youtubeMetadata: { title, description, descriptionSource, creator, thumbnailUrl },
      scope: cacheScope,
    });

    return {
      kind: 'ok',
      productsIncomplete, youtubeRetryAt, youtubeEvidenceExhausted,
      products,
      places: includePlaces ? places : [],
      status,
      finalStage,
      cacheHit: false,
      metadata: { title, description, descriptionSource, creator, thumbnailUrl },
      durationMs: Math.round(performance.now() - tAll),
    };
  } finally {
    // Includes aborted extraction and failing persistence, not just the success path.
    if (workDir) await videoProvider.cleanup?.(path.join(workDir, 'x'));
  }
}
