import { guardVideoGenerations, needsProductRecovery, captionCoverage, relevantProducts, reconcileVenues, routeIntent, sufficientText } from './findRouting';
import { guardedYoutubeDownload } from '../providers/video/youtubeCooldown';
import { randomUUID } from 'node:crypto';
import { addResource, localEvent, meteringEnabled } from '../finops/meter';
import { videoCacheVersion, complete, frameContext, transcriptWindows, videoBudget, videoLimit, videoVersion, type VideoCoverage } from './findVideoPolicy';
import { recoverSpeech, type transcribeFindVideo } from '../media/findSpeech';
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
import { visualSearchLeads, FIND_EVIDENCE_VERSION, textSettlesFindProducts, groundPlaceLocality, prepareFindHypotheses, retainFindHypotheses } from './findEvidence';

export type VideoSourceMetadata = {
  title: string;
  description: string;
  descriptionSource: string;
  creator: string;
  thumbnailUrl: string | null;
};

export type ProgressiveEvidence = {
  coverage?: VideoCoverage;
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
  transcribe?: typeof transcribeFindVideo;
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
      coverage?: VideoCoverage;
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
    ...(includePlaces && videoVersion.getStore()==='v2' && {findVideoV2:true}),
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

  const v2 = params.cacheScope === USER_IMPORT_EXTRACTION_CACHE_SCOPE && videoVersion.getStore() === 'v2';
  if (v2 && !runtime.reasoner && !meteringEnabled()) throw new Error('Find v2 requires FinOps metering');
  const coverage: VideoCoverage = {version:'v2', speech:'unknown', visual:'missing', durationMs:0,
    frames:0, requested:params.branches ?? {products:true,places:true}, windows:0, processed:0, declined:0, truncated:false};
  const admit = videoBudget(admin, coverage, !!runtime.reasoner);
  const baseScope = v2 ? USER_IMPORT_EXTRACTION_CACHE_SCOPE + '-' + videoCacheVersion : params.cacheScope;
  const branch = params.branches && params.cacheScope===USER_IMPORT_EXTRACTION_CACHE_SCOPE
    ? !params.branches.products?'places':!params.branches.places?'products':null : null;
  const cacheScope=branch?`${baseScope}-${branch}`:baseScope;
  const readCache=runtime.readCache ?? getVideoExtractionCache;
  const lookup = async (scope?: string) => {
    const hit = await readCache(admin, {platform, externalVideoId, scope});
    if (!hit || !v2) return hit;
    const report = hit.payload.coverage;
    const requested = coverage.requested;
    if (report?.version !== 'v2' || !report.requested || !complete(report) ||
        (requested.products && !report.requested.products) ||
        (requested.places && !report.requested.places)) return null;
    const products = requested.products ? hit.payload.products : [];
    const places = requested.places ? hit.payload.places ?? [] : [];
    if (!products?.length && !places.length) return null;
    return {...hit, payload: {...hit.payload, products, places, coverage: {...report, requested}}};
  };
  const hit = await lookup(baseScope) ?? (branch ? await lookup(cacheScope) : null);
  if (hit) {
    if (v2) await localEvent('find_video_v2',{cache_hit:1,products:hit.payload.products.length,places:hit.payload.places?.length??0});
    emitPipelineEvent('cache.hit', { ingestId: correlationId, cacheKey: hit.cacheKey });
    const meta = hit.payload.youtubeMetadata;
    return {
      kind: 'ok',
      ...(v2 && {coverage:hit.payload.coverage}),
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
  let verifyPublic=false;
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
    verifyPublic=pack.playabilityStatus==='UNPLAYABLE'||pack.playabilityStatus==='ERROR';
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

  const reason = (context:MultimodalContext, stage:'s1'|'s2'|'s3') =>
    reasonValidateRank(admin, context, correlationId, traceId, stage, includePlaces, runtime.reasoner);
  let reasoned = v2 ? {products:[] as ProductCandidate[],places:[] as ExtractedPlaceMention[]} : await reasonValidateRank(admin, ctx, correlationId, traceId, 's1', includePlaces, runtime.reasoner);
  let products = reasoned.products;
  let places = reasoned.places;
  let textEvidence=[title,description,transcript].join('\n');
  const mergeText = async (text:string, timed:CaptionCue[] | undefined, source?:CaptionSource) => {
    for (const window of transcriptWindows(text,timed)) {
      coverage.windows++;
      if (!await admit('text')) break;
      const part = builder.build({platform,externalVideoId,sourceUrl,metadata:ctx.metadata,
        transcriptText:window.text,cues:window.cues,captionSource:source,media:null});
      try {
        const next = await reason(part,'s1');
        products = retainFindHypotheses(products,next.products,textEvidence);
        places.push(...next.places);
        coverage.processed++;
        addResource('find_transcript_chars',window.text.length);
      } catch(error) {
        assertImportWorkActive();
        if (error instanceof Error && /FinOps|token_work_held/.test(error.message)) throw error;
        // Preserve earlier hypotheses. Do not repeat a failed dispatch in this pass.
        break;
      }
    }
  };
  if (v2 && textEvidence.trim()) await mergeText(transcript,cues,captionSource);
  const topic = [title,description].join('\n');
  const intent=routeIntent(topic,coverage.requested);
  function refine() {
    if(!v2)return;
    products=relevantProducts(products,topic,coverage.requested);
    places=coverage.requested.places?reconcileVenues(places,topic,ctx.media?.ocr.flatMap(o=>o.text.split(/\r?\n/))):[];
  }
  refine();
  function decideCoverage() {
    const evidenceText = [textEvidence, ...(ctx.media?.ocr ?? []).map(line => line.text)].join(' ');
    const shared = discoveryStageDecision(products, places, evidenceText);
    if (v2 && !ctx.media && branch !== 'places' && shared.productsSettled && !textSettlesFindProducts(products,textEvidence)) {
      shared.productsSettled=false;
      shared.needsSharedEnrichment=true;
    }
    const result = branch === 'products'
      ? {...shared, earlyPlaces: [], placesSettled: true, needsSharedEnrichment: !shared.productsSettled}
      : shared;
    if (branch==='places') return {...result,productsSettled:true,needsSharedEnrichment:!result.placesSettled,
      productGate:{...result.productGate,pass:true}};
    if (v2 && ctx.media && coverage.requested.places && !result.placesSettled &&
        (places.length || ctx.media.ocr.some(o=>/restaurant|café|cafe|hotel|museum|resort/i.test(o.text)))) {
      result.needsSharedEnrichment=true;
    }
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
  const textStatus=()=>sufficientText(products,places,coverage.requested,textEvidence,decision.productsSettled);
  const initial=textStatus();
  const caption = v2 ? captionCoverage(title,description,transcript,products) : 'supported';
  const textComplete = () => coverage.windows===coverage.processed && !coverage.declined;
  const textReady=v2 && caption==='supported' && initial.products && initial.places && textComplete();
  if(v2){
    coverage.caption=caption;
    coverage.textIdentity=textSettlesFindProducts(products,textEvidence);
    coverage.expected=intent.expected;
    coverage.expectedProducts=intent.expectedProducts;
    coverage.expectedPlaces=intent.expectedPlaces;
    coverage.route=textReady?'metadata':'partial';
  }
  let gate = decision.productGate;
  let enrichmentFailed = false;
  let incompleteSampling = false;
  let youtubeEvidenceExhausted = false;
  let youtubeRetryAt: number | undefined;
  const retainedPlaces = new Map<string, ExtractedPlaceMention>();
  const publish = (stage: string, finalEvidence = false) => {
    if (!includePlaces) return;
    assertImportWorkActive();
    refine();
    decision = decideCoverage();
    if(v2 && !finalEvidence && stage==='stage1' && !textReady){
      decision.productsSettled=caption==='supported' && textComplete() && initial.products && products.length>0;
      // Do not send noisy speech leads to a paid search before visual corroboration.
      if(caption!=='supported' || !textComplete() || !initial.places)decision.earlyPlaces=[];
    }
    if(v2 && !finalEvidence && stage!=='stage1'){
      decision.earlyPlaces=[];
      decision.productsSettled=false;
    }
    gate = decision.productGate;
    for (const place of decision.earlyPlaces) retainedPlaces.set(placeHypothesisKey({ extractedName: place.name, ...place }), place);
    params.onEvidence?.({ ...(v2 && {coverage:{...coverage}}), products, places, earlyPlaces: decision.earlyPlaces,
      finalStage: stage, cacheHit: false, productsSettled: decision.productsSettled || (finalEvidence && !enrichmentFailed),
      productsIncomplete: finalEvidence && enrichmentFailed && !decision.productGate.pass, placesSettled: decision.placesSettled || finalEvidence, finalEvidence });
  };
  publish('stage1');
  emitPipelineEvent('stage.gate', { ingestId: correlationId, stage: 1, ...gate });

  let finalStage = 'stage1';
  let media: MediaUnderstandingResult | null = null;
  let frames: FrameRef[] = [];
  let workDir: string | null = null;
  const needsIdentity = () => coverage.requested.products &&
    needsProductRecovery(products,topic,intent.expectedProducts);
  let targetTimes:number[]=[];
  let videoLocal: string | null = null;
  let durationMs = 0;
  let suggestedTimes: number[] = [];

  const composite = new CompositeMediaUnderstanding(
    new OpenAiVisionProvider(admin, includePlaces, 'low', v2),
    new GoogleVisionOcrProvider(),
    new GoogleVisionLogoProvider(),
    new OpenAiSceneProvider(admin),
    !includePlaces ? 0 : !v2 ? 2 : intent.venueOnly ? 0 : 1,
    !v2 ? undefined : intent.venueOnly ? {ocr:3,logo:0} : {ocr:2,logo:1},
  );
  const mu = runtime.media ?? composite;
  const videoProvider = runtime.video ?? new YtDlpVideoProvider();

  try {
    const normalVisualPass = v2 ? !textReady : needsStage2Enrichment({
        stage1Pass: includePlaces ? !decision.needsSharedEnrichment : gate.pass,
        transcriptAvailable: ctx.transcript.available,
        transcriptLength: ctx.transcript.length,
      });
    const recovery = !normalVisualPass && includePlaces && decision.productsSettled && await params.requestVisualRecovery?.();
    if (normalVisualPass || recovery) {
      if(v2 && recovery) coverage.route='partial';
      try {
        workDir = await (runtime.workDir ? runtime.workDir() : fs.mkdtemp(path.join(os.tmpdir(), 'mystash-extract-')));
        // The same durable YouTube receipt owns dispatch, replay and fallback.
        // A transient player error alone cannot establish public availability.
        let seconds=60;
        if(v2 && platform==='youtube' && !runtime.video && (directVideoAllowed||verifyPublic)){
          const probe=await guardedYoutubeDownload(randomUUID(),async()=>{
            const r=await probeYtDlpJson(sourceUrl,10000);
            if(!r.ok && /HTTP Error 429/.test(r.stderr))throw new YoutubeRateLimited(Date.now()+300000);
            return r;
          });
          directVideoAllowed=probe.ok && probe.json.id===externalVideoId && probe.json.availability==='public' &&
            Number(probe.json.age_limit??0)<18 && probe.json.is_live!==true;
          if(probe.ok && Number(probe.json.duration)>0 && Number.isFinite(Number(probe.json.duration))){
            coverage.durationMs=Math.ceil(Number(probe.json.duration)*1000);
            seconds=Math.min(180,Math.max(60,Math.ceil(coverage.durationMs/1000)));
          }
        }
        const clip={seconds,admit:()=>admit('clip',coverage.requested.products ? clip : undefined)};
        const recover = includePlaces && platform === 'youtube'
          ? (runtime.videoRecovery ?? findVideoRecovery)(admin, correlationId, externalVideoId,
              params.branches ?? { products:true, places:true }, directVideoAllowed, [title,description.slice(0,600),transcript.slice(0,400)].filter(Boolean).join('\n'),
              v2 ? clip : undefined)
          : undefined;
        const download = () => videoProvider.download(sourceUrl, workDir!, {singleAttempt:!!recover});
        const result = recover ? await recover(download) : {downloaded:await download()};
        let acquired=result.downloaded;
        if ('visual' in result && result.visual) {
          assertImportWorkActive();
          products = retainFindHypotheses(products, result.visual.products, textEvidence);
          places = [...places, ...result.visual.places];
          finalStage = 'gemini_youtube';
          publish(finalStage);
          if(v2){
            coverage.visual='clip';
            coverage.clipSeconds=clip.seconds;
            targetTimes=result.visual.products.flatMap(p=>typeof p.evidence==='object' && p.evidence.geminiVisual &&
              !(p.brand && p.model) ? [Math.round(p.evidence.geminiVisual.seconds*1000)] : []);
            const enough = !needsIdentity() && products.length >= intent.expectedProducts && places.length >= intent.expectedPlaces &&
              products.length + places.length > 0 && (!intent.venue || places.length > 0);
            if(coverage.durationMs>0 && coverage.durationMs<=clip.seconds*1000 && enough && textComplete())coverage.route='gemini';
            else if(!result.replayed) acquired=await download();
          }
        }
        if(acquired){
          const downloaded=acquired;

          videoLocal = downloaded.localPath;
          durationMs = downloaded.durationMs || (await probeDurationMs(videoLocal));
          if (v2) {
            coverage.durationMs=durationMs;
            const speech = await recoverSpeech(videoLocal,durationMs,cues ?? [],runtime.transcribe);
            coverage.speech=speech.state;
            if (speech.state==='transcribed' || speech.state==='partial') {
              // Retain platform text as independent evidence, skip exact repeated segments.
              const known = new Set(cues?.map(c=>c.text.trim().toLowerCase()));
              const novel = speech.cues.filter(c=>!known.has(c.text.toLowerCase()));
              captionSource = {provider:'whisper',language:speech.language,kind:'automatic'};
              const spoken = novel.map(c=>c.text).join(' ');
              textEvidence += '\n'+spoken;
              if (spoken) await mergeText(spoken,novel,captionSource);
              transcript = [transcript,spoken].filter(Boolean).join(' ');
              cues = [...(cues??[]),...novel].sort((a,b)=>a.startMs-b.startMs);
              publish('speech');
            }
            // Reuse the local cue boundaries to target existing OCR slots at
            // possible model labels. Do not dispatch extra OCR or vision calls.
            for(const product of products) {
              if(!product.sources.includes('TRANSCRIPT') || !product.model) continue;
              const label=product.model.toLowerCase();
              const cue=cues?.find(c=>c.text.toLowerCase().includes(label));
              if(cue) targetTimes.push(Math.round((cue.startMs+(cue.endMs ?? cue.startMs))/2));
            }
            decision=decideCoverage();
            const spoken=textStatus();
            if (!recovery && !needsIdentity() && caption==='supported' && spoken.products && spoken.places && coverage.windows===coverage.processed &&
              !coverage.declined && speech.state==='transcribed') coverage.route='speech';
            else if (!await admit('visual')) throw new Error('Find visual budget unavailable');
          }
          if(coverage.route!=='speech'){
          const extracted = await (runtime.adaptiveFrames ?? extractAdaptiveFrames)({
            videoPath: videoLocal,
            outDir: path.join(workDir, 'frames_s2'),
            scanShots: includePlaces || v2,
            ...(v2 && targetTimes.length && {targetTimes}),
            ingestId: correlationId,
          });
          frames = extracted.frames;
          if (v2) {
            incompleteSampling = !!extracted.durationUnknown || frames.length < (extracted.requestedFrames ?? 0);
            coverage.durationMs = extracted.durationUnknown ? 0 : extracted.durationMs || durationMs;
          }
          suggestedTimes = extracted.suggestedTimes ?? [];
          durationMs = extracted.durationMs || durationMs;
          const uploaded = await (runtime.upload ?? uploadFramesToStorage)(admin, {
            ingestId: correlationId,
            stage: 'stage2',
            frames,
          });
          frames = uploaded.frames;
          media = await abortImportOperation(mu.analyze({ frames, ingestId: correlationId, traceId, ...(v2 && targetTimes.length && {targetTimes}),
            ...(v2 && !recovery && frames.length < cfg.stage3MaxFrames && {reserveLateOcr:
              targetTimes.some(t=>t>=0 && t<durationMs && !frames.some(f=>Math.abs(f.timestampMs-t)<750))}) }));
          ctx = builder.build({
            platform,
            externalVideoId,
            sourceUrl,
            metadata: ctx.metadata,
            transcriptText: transcript, cues, captionSource,
            media,
          });
          reasoned = await reason(v2 ? frameContext(ctx) : ctx,'s2');
          products = includePlaces ? retainFindHypotheses(products, reasoned.products, textEvidence) : reasoned.products;
          places = v2 ? [...places,...reasoned.places] : reasoned.places;
          gate = discoveryStageDecision(products, places, [title, description, transcript].join(' ')).productGate;
          enrichmentFailed = !frames.length || Boolean(media?.providerMeta.failed?.length);
          finalStage = 'stage2';
          publish(finalStage);
          emitPipelineEvent('stage.gate', { ingestId: correlationId, stage: 2, ...gate });
          }
        }
      } catch (e) {
        assertImportWorkActive();
        if (v2 && e instanceof Error && /FinOps|token_work_held/.test(e.message)) throw e;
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

    const venueListCovered = v2 && intent.venueOnly && intent.expected>0 &&
      new Set(places.filter(p=>p.city||p.locality).map(p=>p.name.trim().toLowerCase())).size >= intent.expected;
    if ((!v2 || (media && !coverage.declined && !venueListCovered && !(intent.venueOnly && decision.placesSettled))) && !recovery && (includePlaces ? decision.needsSharedEnrichment : !gate.pass) && videoLocal) {
      try {
        const maxTotal = cfg.stage3MaxFrames;
        const missingTs = planStage3Timestamps(durationMs || 15_000, frames, maxTotal, suggestedTimes, v2 ? targetTimes : []);
        let newFrames: FrameRef[] = [];
        if (missingTs.length > 0 && workDir && (!v2 || await admit('deep'))) {
          const more = await (runtime.moreFrames ?? extractFramesAtTimestamps)({
            videoPath: videoLocal,
            timestampsMs: missingTs,
            outDir: path.join(workDir, 'frames_s3'),
            ingestId: correlationId,
          });
          if (v2 && more.length < missingTs.length) incompleteSampling = true;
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
            ...(v2 && targetTimes.length && {targetTimes}),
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
          reasoned = await reason(v2 ? frameContext(ctx) : ctx,'s3');
          products = includePlaces ? retainFindHypotheses(products, reasoned.products, textEvidence) : reasoned.products;
          places = v2 ? [...places,...reasoned.places] : reasoned.places;
          gate = discoveryStageDecision(products, places, [title, description, transcript].join(' ')).productGate;
          enrichmentFailed = (v2 && enrichmentFailed) || !frames.length || Boolean(media?.providerMeta.failed?.length);
          finalStage = 'stage3';
          publish(finalStage);
          emitPipelineEvent('stage.gate', { ingestId: correlationId, stage: 3, ...gate });
        }
      } catch (e) {
        if (v2) {
          assertImportWorkActive();
          if (e instanceof Error && /FinOps|token_work_held/.test(e.message)) throw e;
        }
        enrichmentFailed = true;
        emitPipelineEvent('stage.gate', {
          ingestId: correlationId,
          stage: 3,
          pass: false,
          error: (e as Error).message?.slice(0, 200),
        });
      }
    }

    if (v2) {
      if (media && coverage.requested.products) products.push(...visualSearchLeads(media,products,intent.venueOnly));
      refine();
      // Keep unsupported promotional mentions searchable. Don't automatically attach
      // a merchant or publish a direct destination just because an ad names a model.
      if (caption==='promotion' || caption==='conflict') {
        products=products.map(p=>{
          if (!p.sources.includes('METADATA') || p.sources.some(s=>s!=='METADATA') ||
              typeof p.evidence==='string') return p;
          return {...p, merchantUrl:undefined, image:undefined, evidence:{...p.evidence,
            identification:{version:1,kind:'possible',reason:'unconfirmed_caption'}}};
        });
      }
      products=guardVideoGenerations(products,[
        ...(media?.ocr.flatMap(line=>line.text.split(/\r?\n/))??[]),
        ...products.flatMap(p=>typeof p.evidence==='object' && p.evidence.geminiVisual?.inscription?[p.evidence.geminiVisual.inscription]:[]),
      ],topic,media?.ocr.flatMap(line=>line.text.split(/\r?\n/))??[]);
      coverage.frames = media?.frames.length ?? 0;
      if (coverage.frames) coverage.visual = incompleteSampling || enrichmentFailed || coverage.frames < frames.length ||
        media?.providerMeta.calls?.some(call => call.outcome==='disabled') ? 'partial' : 'sampled';
      coverage.truncated = products.length > videoLimit;
      if(coverage.visual==='sampled' && !coverage.declined && coverage.windows===coverage.processed &&
        ['captions','silent','transcribed'].includes(coverage.speech))coverage.route='frames';
      const done=coverage.route!=='partial' && textComplete();
      const empty=!products.length && !places.length;
      const reliableText=caption==='supported' && textComplete();
      coverage.satisfied={
        products:!coverage.requested.products || (!empty && ((reliableText && initial.products && products.length>0) ||
          (done && products.length>=intent.expectedProducts))),
        places:!coverage.requested.places || (!empty && ((reliableText && initial.places && places.length>0) ||
          (done && places.length>=intent.expectedPlaces))),
      };
      if((recovery && !done) || (coverage.route!=='metadata' && needsIdentity()) ||
        products.some(p=>typeof p.evidence==='object' && p.evidence.identification?.reason==='generation_conflict'))coverage.satisfied.products=false;
      // A product-only shortfall should not fail an unrelated places branch.
      if(!intent.venue && !places.length && products.length && !coverage.satisfied.products &&
         coverage.visual!=='partial' && !coverage.declined && textComplete())coverage.satisfied.places=true;
      if(!complete(coverage)) coverage.route='partial';
      await localEvent('find_video_v2',{cache_hit:0,duration_ms:coverage.durationMs,
        ['route_'+coverage.route]:1,sampled_frames:coverage.frames,windows:coverage.windows,processed:coverage.processed,
        declined:coverage.declined,products:products.length,places:places.length,
        complete:Number(complete(coverage)),text_identity:Number(coverage.textIdentity),['caption_'+caption]:1,['speech_'+coverage.speech]:1,['visual_'+coverage.visual]:1});
    }
    if(v2)retainedPlaces.clear(); // All earlier mentions are retained by refine().
    products = enrichEvidence(products, frames, includePlaces);
    // Preserve only early text-grounded mentions, plus the final unchanged reasoner output.
    if (includePlaces) {
      for (const place of places) retainedPlaces.set(placeHypothesisKey({ extractedName: place.name, ...place }), place);
      places = [...retainedPlaces.values()];
      publish(finalStage, true);
    }
    const status: 'ready_for_review' | 'review_required' =
      products.length > 0 ? 'ready_for_review' : 'review_required';

    const productsIncomplete = includePlaces && enrichmentFailed && !gate.pass &&
      (!v2 || (!products.length && !places.length && !coverage.declined));
    const missingModality = media?.providerMeta.calls?.some(call => call.outcome === 'disabled');
    const cacheable = !includePlaces || (!enrichmentFailed && (products.length > 0 || !missingModality));
    if (cacheable && (!v2 || (complete(coverage) && products.length+places.length>0)) && finalStage !== 'gemini_youtube') {
      try {
        await (runtime.writeCache ?? setVideoExtractionCache)(admin, {
          platform,
          externalVideoId,
          products,
          places: includePlaces ? places : [],
          finalStage,
          status,
          youtubeMetadata: { title, description, descriptionSource, creator, thumbnailUrl },
          ...(v2 && {coverage}),
          scope: cacheScope,
        });
      } catch (error) {
        assertImportWorkActive();
        if (!v2 || (error instanceof Error && /FinOps|token_work_held/.test(error.message))) throw error;
        addResource('find_cache_write_failed', 1);
      }
    }

    return {
      kind: 'ok',
      ...(v2 && {coverage}),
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
