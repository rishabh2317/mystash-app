import {registerApiHealth} from './diagnostics/apiHealth';
import { configureTrustedIngress } from './public-stash/trustedIngress';
import { createUserService, UserServiceError } from './user/factory';
import {protectCreateReplay} from './tokens/createReplay';
import {registerTokenRoutes} from './tokens/routes';
import {geminiModelAccess} from './providers/video/geminiAccess';
import { meteringEnabled, withOperation } from './finops/meter';
import { registeredFreeTestWorkers } from './workers/freeTestBudget';
import {registerPublicStashWeb} from './public-stash/web';
import {registerPublicStashRoutes} from './public-stash/routes';
import { registerFindRoutes } from './user-import/find/routes';
import { registerPrivateImageRoutes } from './user-import/media/routes';
import {schemaReadiness} from './user-import/find/readiness';
import { assertSharedSchema, assertVideoSchema } from './user-import/find/schema';
import { analyticsContextMiddleware } from './analytics/context';
import { registerAnalyticsRoutes } from './analytics/routes';
import { Buffer } from 'node:buffer';
import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { detectPlatform } from './pipeline/detect';
import { ingestLog } from './pipeline/ingestLog';
import { parseSupportedVideoUrl, unsupportedVideoUrlMessage } from './pipeline/sourceIdentity';
import { admitPreview, Busy } from './pipeline/merchantConcurrency';
import { creatorProductLinks } from './pipeline/urlCanonicalization';
import { studioVideoMetadata, createManualIngest, retryUnresolvedIngestDrafts } from './manualIngest';
import {
  appendManualProductsToIngest,
  ManualAppendError,
} from './manualProductAppend';
import { requireAuthUser } from './auth/requireAuth';
import { createSupabaseAdmin } from './supabase';
import { handlePublishIngest } from './publish';
import { logger } from './logger';
import { admitCreate } from './workers/createDispatch';
import { startEmbeddedIngestPipelineWorker } from './workers/ingestPipelineWorker';
import { getBullmqCommandRedis } from './workers/redisConnection';
import {overdueQueues,registerProgressProbe} from './diagnostics/ingestionProgress';
import { ingestionReadiness } from './workers/ingestionRuntime';
import { trackFreeTestWorker } from './workers/freeTestBudget';
import { startProductResolveWorker } from './product-intelligence';
import { getEnv } from './env';
import { createProductRedirectHandler } from './shopping/productRedirect';
import { registerCollectionRoutes } from './collection/routes';
import { registerDiscoveryRoutes } from './collection/discovery';
import { registerUserRoutes } from './user/routes';
import { registerAccountDeletionRoutes, startAccountDeletionWorker } from './user/accountDeletion';
import { registerEngagementRoutes } from './engagement/routes';
import { checkSearchReadiness, logSearchRuntime } from './search/factory';
import { registerSearchRoutes } from './search/routes';
import { registerCartRoutes } from './cart/routes';
import { registerPlaceRoutes } from './place/routes';
import { registerUserImportRoutes } from './user-import/routes';
import { registerShareAcceptanceRoutes } from './user-import/share/routes';
import { registerShareReviewRoutes } from './user-import/share/reviewRoutes';
import { registerProductAiReviewRoutes } from './ai-review/routes';
import { registerProductPageRoutes } from './product-page/routes';
import { registerMerchantPricingRoutes } from './merchant-pricing/routes';
import { registerConnectedAccountRoutes } from './connected-accounts/routes';
import { registerBrandCampaignRoutes } from './brand-campaign/routes';
import { registerCreatorLibraryRoutes } from './creator-library/routes';
import { registerNotificationRoutes } from './notifications/routes';

if (typeof globalThis.btoa !== 'function') {
  Object.assign(globalThis, {
    btoa(bin: string) {
      return Buffer.from(bin, 'binary').toString('base64');
    },
  });
}

const app = express();
// Express resolves the first untrusted hop. Trust only the operator's ingress CIDRs.
configureTrustedIngress(app);
const PORT = Number(process.env.PORT) || 8787;
const HOST = '0.0.0.0';

app.use(cors({ origin: true }));
app.use(express.json({ limit: '512kb' }));
app.use(analyticsContextMiddleware);
registerAnalyticsRoutes(app);

registerPublicStashWeb(app);

if (process.env.MYSTASH_DIAGNOSTICS_WORKER_PROBE==='true') {
  const limit=Number(process.env.MYSTASH_DIAGNOSTICS_JOB_MAX_AGE_MS??900000);
  if (!Number.isSafeInteger(limit) || limit<=0) throw Error('Invalid diagnostic job age');
  const redis=getBullmqCommandRedis().duplicate({lazyConnect:true,enableOfflineQueue:false,commandTimeout:3000,maxRetriesPerRequest:1});
  // Poll failures are reported by the sampler without printing connection details.
  redis.on('error',()=>undefined);
  registerProgressProbe(app,async()=>{
    if (redis.status==='wait' || redis.status==='end') await redis.connect();
    return overdueQueues(redis,Date.now(),limit);
  },(state,queues)=>logger.info({state,queues},'diagnostics.ingestion_progress'));
}

app.get('/live',(_req,res)=>res.status(200).json({ok:true}));
const sharedSchemaReady = schemaReadiness(()=>assertSharedSchema(createSupabaseAdmin()),error=>{
  logger.warn({message:error instanceof Error?error.message:'Schema unavailable'},'shared.schema.not_ready');
});
const findSchemaReady = schemaReadiness(()=>assertVideoSchema(createSupabaseAdmin()),error=>{
  logger.warn({message:error instanceof Error?error.message:'Schema unavailable'},'find.schema.not_ready');
});
registerApiHealth(app, () => sharedSchemaReady.available());
app.use(async (_req, res, next) => {
  if (!(await sharedSchemaReady.available())) { res.status(503).json({ error: 'Find schema incompatible', ready: false }); return; }
  next();
});

// Fail closed for video admission while keeping existing results and unrelated APIs available.
app.all(['/health/find','/imports','/imports/accept','/imports/:importId/retry','/finds/:findId/retry'],async (req,res,next)=>{
  if ((req.method==='POST'||req.path==='/health/find') && !(await findSchemaReady.available())) {
    res.status(503).json({error:'Find video schema unavailable',ready:false});
    return;
  }
  next();
});

// A denied Create must leave both the wallet and the retry key available.
app.post(['/ingest', '/ingest/manual', '/collections'], async (req, res, next) => {
  const user = await requireAuthUser(req, res);
  if (!user) return;
  try {
    const service = createUserService(createSupabaseAdmin());
    await service.ensureFromAuth(user);
    await service.assertCanCreateCollections(user.id);
  } catch (error) {
    if (error instanceof UserServiceError) {
      res.status(error.statusCode).json({ error: error.message });
    } else {
      logger.error({ err: error }, 'create.eligibility_unavailable');
      res.status(503).json({ error: 'create_admission_unavailable' });
    }
    return;
  }
  next();
});
app.use(protectCreateReplay);
registerPublicStashRoutes(app);

// Liveness stays backward compatible; readiness also checks an ingestion consumer.
app.get('/ready/ingestion', async (_req, res) => {
  const redis = getBullmqCommandRedis();
  const result = await ingestionReadiness({
    ping: () => redis.ping(), persistence: () => redis.info('persistence'),
    clients: () => redis.client('LIST') as Promise<string>,
  });
  res.status(result.ready ? 200 : 503).json({ ...result, meteringEnabled: meteringEnabled(), tokenDispatchContract:2,
    scopedFindEnabled: process.env.FIND_SCOPED_BRANCHES_ENABLED === 'true',
    geminiModelAccess,
    youtubeVisualOrder: process.env.FIND_GEMINI_YOUTUBE_FALLBACK === 'true' && meteringEnabled() ? 'gemini_then_download' : 'download',
    releaseCommit: process.env.RENDER_GIT_COMMIT ?? null,
    geminiYoutubeFallbackEnabled: meteringEnabled() && !!process.env.GEMINI_API_KEY && process.env.FIND_GEMINI_YOUTUBE_FALLBACK === 'true',
    visualRecoveryEnabled: meteringEnabled() && process.env.FIND_VISUAL_RECOVERY === 'true',
    embeddedWorkers: registeredFreeTestWorkers().length });
});

app.get('/ready/search', async (_req, res) => {
  try { res.json(await checkSearchReadiness()); }
  catch { res.status(503).json({ ready: false, backend: 'unavailable' }); }
});

app.get('/products/:id/redirect', createProductRedirectHandler(createSupabaseAdmin()));
registerProductAiReviewRoutes(app, createSupabaseAdmin());
registerProductPageRoutes(app);
registerMerchantPricingRoutes(app);

registerCollectionRoutes(app);
registerDiscoveryRoutes(app);
registerUserRoutes(app);
registerAccountDeletionRoutes(app);
registerEngagementRoutes(app);
registerSearchRoutes(app);
registerCartRoutes(app);
registerPlaceRoutes(app);
registerTokenRoutes(app);
registerUserImportRoutes(app);
registerPrivateImageRoutes(app);
registerFindRoutes(app);
registerShareAcceptanceRoutes(app);
registerShareReviewRoutes(app);
registerConnectedAccountRoutes(app);
registerCreatorLibraryRoutes(app);
registerBrandCampaignRoutes(app);
registerNotificationRoutes(app);

logSearchRuntime();

/**
 * Same contract as Edge `ingest-url`: Bearer user JWT; creates `ingest_requests` and returns immediately.
 * Automatic extraction is accepted through the transactional Create outbox.
 */
/**
 * Manual curation: video URL + 1–5 unique product page URLs.
 * Fetches Open Graph / JSON-LD for each product and writes `ingest_draft_products`.
 */
app.post('/ingest/video-preview', async (req, res) => {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;
    await createUserService(createSupabaseAdmin()).assertCanCreateCollections(user.id);
    await admitPreview(user.id);
    const video = await studioVideoMetadata(req.body?.source_url);
    if (!video) {
      res.status(400).json({ error: 'Choose a YouTube video or Instagram Reel.' });
      return;
    }
    res.set('Cache-Control', 'no-store').json(video);
  } catch (error) {
    res.status((error as { statusCode?: number }).statusCode ?? 503)
      .json({ error: 'Video preview unavailable.' });
  }
});

app.post('/ingest/manual', async (req, res) => {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;

    const body = req.body as { source_url?: string; product_urls?: unknown; video_title?: string; videoTitle?: string };
    const sourceUrl = (body.source_url ?? '').trim();
    const platform = sourceUrl ? detectPlatform(sourceUrl) : 'collection';
    if (sourceUrl && (platform === 'unknown' || !parseSupportedVideoUrl(sourceUrl))) {
      res.status(400).json({ error: 'Use a YouTube video or Instagram Reel.' });
      return;
    }

    const rawList = body.product_urls;
    if (!Array.isArray(rawList)) {
      res.status(400).json({ error: 'product_urls must be an array of URLs' });
      return;
    }

    const normalized = [...creatorProductLinks(rawList).values()];
    if (rawList.length > 25 || (normalized.length !== rawList.length &&
        (platform !== 'collection' || rawList.some(url => !creatorProductLinks([url]).size)))) {
      res.status(400).json({ error: 'Check for invalid links or repeated products, including different tracking tags.' });
      return;
    }

    if (normalized.length < 1 || normalized.length > 5) {
      res.status(400).json({ error: 'Add 1–5 unique http(s) product links' });
      return;
    }

    const admin = createSupabaseAdmin();
    const traceId = crypto.randomUUID();

    try {
      await createUserService(admin).assertCanCreateCollections(user.id);
      await admitPreview(user.id);
      const videoTitleFromClient = String(body.video_title ?? body.videoTitle ?? '').trim() || undefined;
      const out = await withOperation({id:traceId,kind:'create',action:'manual',userId:user.id,sourceType:platform}, () => createManualIngest(admin, {
        userId: user.id,
        sourceUrl,
        productUrls: platform === 'collection' ? rawList : normalized,
        traceId,
        videoTitleFromClient,
      }));
      res.json(out);
    } catch (e) {
      if (e instanceof Busy) {
        res.status(e.statusCode).json({ error: e.message });
        return;
      }
      const msg = (e as Error).message ?? 'Manual ingest failed';
      ingestLog('warn', 'ingest.manual_failed', { traceId, message: msg.slice(0, 200) });
      res.status(400).json({ error: msg });
    }
  } catch (e) {
    logger.error(e);
    res.status(500).json({ error: (e as Error).message ?? 'Server error' });
  }
});

app.post('/ingest/:ingestId/resolve-unresolved', async (req, res) => {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;

    const ingestId = String(req.params.ingestId ?? '').trim();
    if (!ingestId) {
      res.status(400).json({ error: 'ingestId required' });
      return;
    }

    const admin = createSupabaseAdmin();
    const { data: ingest } = await admin
      .from('ingest_requests')
      .select('id, user_id')
      .eq('id', ingestId)
      .maybeSingle();
    if (!ingest || ingest.user_id !== user.id) {
      res.status(404).json({ error: 'Ingest not found' });
      return;
    }

    const out = await withOperation({id:crypto.randomUUID(),parentId:ingestId,userId:user.id,kind:'create',action:'resolve'}, () => retryUnresolvedIngestDrafts(admin, ingestId));
    res.json({ ok: true, ...out });
  } catch (e) {
    logger.error(e);
    res.status(500).json({ error: (e as Error).message ?? 'Server error' });
  }
});

/**
 * UX-CREATE-B.3 — append product URLs to an exact ingest.
 * Ownership is by ingestId only (never source-URL heuristics).
 */
app.post('/ingest/:ingestId/products', async (req, res) => {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;

    const ingestId = String(req.params.ingestId ?? '').trim();
    if (!ingestId) {
      res.status(400).json({ error: 'ingestId required' });
      return;
    }

    const body = req.body as { product_urls?: unknown };
    const rawList = body.product_urls;
    if (!Array.isArray(rawList)) {
      res.status(400).json({ error: 'product_urls must be an array of URLs' });
      return;
    }
    if (rawList.length < 1 || rawList.length > 5 || rawList.some(url => typeof url !== 'string')) {
      res.status(400).json({ error: 'Add 1–5 product URLs.' });
      return;
    }
    try {
      await admitPreview(user.id);
    } catch (error) {
      if (!(error instanceof Busy)) throw error;
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const productUrls = rawList as string[];

    const admin = createSupabaseAdmin();
    const traceId = crypto.randomUUID();
    try {
      const out = await withOperation({id:traceId,parentId:ingestId,userId:user.id,kind:'create',action:'append'}, () => appendManualProductsToIngest(admin, {
        userId: user.id,
        ingestId,
        productUrls,
        traceId,
      }));
      res.json(out);
    } catch (e) {
      if (e instanceof ManualAppendError) {
        res.status(e.httpStatus).json({ error: e.message, code: e.code });
        return;
      }
      throw e;
    }
  } catch (e) {
    logger.error(e);
    res.status(500).json({ error: (e as Error).message ?? 'Server error' });
  }
});

app.patch('/ingest/:ingestId/products/:externalId', async (req, res) => {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;
    await createUserService(createSupabaseAdmin()).assertCanCreateCollections(user.id);
    await admitPreview(user.id);
    const { saveCreatorDetails } = await import('./pipeline/creatorRecovery');
    await saveCreatorDetails(user.id, req.params.ingestId, req.params.externalId, req.body ?? {});
    res.json({ ok: true });
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode ?? 503;
    res
      .status(status)
      .json({
        error: status >= 500 ? 'Could not finish saving. Retry your changes.' : (error as Error).message,
      });
  }
});

app.post('/publish', handlePublishIngest);

app.post('/ingest', async (req, res) => {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;

    const httpTraceId = crypto.randomUUID();
    const admin = createSupabaseAdmin();

    const body = req.body as {
      source_url?: string;
      video_title?: string;
      videoTitle?: string;
      /** `automatic` (default) runs video product extraction; `manual` skips it. */
      product_acquisition?: string;
      productAcquisition?: string;
    };
    const sourceUrl = (body.source_url ?? '').trim();
    if (!sourceUrl) {
      res.status(400).json({ error: 'source_url required' });
      return;
    }
    const acquisitionRaw = String(body.product_acquisition ?? body.productAcquisition ?? 'automatic')
      .trim()
      .toLowerCase();
    const productAcquisition = acquisitionRaw === 'manual' ? 'manual' : 'automatic';

    let parsed: URL;
    try {
      parsed = new URL(sourceUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL' });
      return;
    }

    const identity = parseSupportedVideoUrl(parsed.href);
    if (!identity) {
      ingestLog('warn', 'ingest.unsupported_platform', { httpTraceId, sourceHost: parsed.hostname });
      res.status(400).json({ error: unsupportedVideoUrlMessage() });
      return;
    }
    const platform = identity.platform;
    const canonicalUrl = identity.canonicalUrl;
    const ytId = platform === 'youtube' ? identity.externalId : null;
    const thumbnail =
      platform === 'youtube' && ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : null;

    ingestLog('info', 'ingest.accepted', {
      httpTraceId,
      userId: user.id,
      platform,
      sourceHost: parsed.hostname,
      externalId: identity.externalId,
    });

    const customTitle = String(body.video_title ?? body.videoTitle ?? '').trim();
    const videoTitle =
      customTitle.slice(0, 200) || (platform === 'youtube' ? 'YouTube Short' : 'Instagram Reel');

    let preparedId: string | undefined;
    let existing: { id: string; status: string; collection_id: string | null } | null = null;
    if (productAcquisition === 'automatic') {
      const prepared = await admin.rpc('create_dispatch_prepare', {
        p_user: user.id, p_url: canonicalUrl, p_original: sourceUrl, p_platform: platform,
        p_title: videoTitle, p_thumbnail: thumbnail, p_trace: httpTraceId,
      });
      if (prepared.error || !prepared.data) throw Object.assign(new Error('Create admission unavailable'), {statusCode: 503});
      if (prepared.data.busy) {
        res.set('Retry-After', '2').status(409).json({error:'create_already_processing'});
        return;
      }
      if (prepared.data.existing) existing = prepared.data;
      else preparedId = prepared.data.id;
    } else {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await admin
        .from('ingest_requests')
        .select('id, status, collection_id')
        .eq('user_id', user.id)
        .in('source_url', [...new Set([canonicalUrl, sourceUrl])])
        .in('status', ['draft', 'processing', 'ready_for_review', 'review_required', 'failed'])
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      existing = data;
    }

    if (existing?.id && existing.status === 'failed') {
      if (productAcquisition === 'manual') {
        await admin
          .from('ingest_requests')
          .update({ status: 'review_required', updated_at: new Date().toISOString() })
          .eq('id', existing.id);
        res.json({
          ingestId: existing.id,
          sourceUrl: canonicalUrl,
          platform,
          videoTitle: platform === 'youtube' ? 'YouTube Short' : 'Instagram Reel',
          thumbnail: thumbnail ?? undefined,
          stashScore: 4.5,
          products: [],
          status: 'review_required',
          extractionPending: false,
          extractionSource: 'manual_deferred',
          extractionDurationMs: 0,
          traceId: httpTraceId,
          extractionStatus: undefined,
          extractionError: null,
          pipelineMeta: { reused: true, productAcquisition: 'manual', recoveredFromFailed: true },
        });
        return;
      }
      await admitCreate(admin, existing.id, httpTraceId, { retry: true });
      if (existing.collection_id) {
        const { notifyMediaProcessingStarted } = await import('./collection/ingestBridge');
        await notifyMediaProcessingStarted(admin, existing.collection_id, existing.id);
      }
      res.json({
        ingestId: existing.id,
        sourceUrl: canonicalUrl,
        platform,
        videoTitle: platform === 'youtube' ? 'YouTube Short' : 'Instagram Reel',
        thumbnail: thumbnail ?? undefined,
        stashScore: 4.5,
        products: [],
        status: 'processing',
        extractionPending: true,
        extractionSource: 'queued',
        extractionDurationMs: 0,
        traceId: httpTraceId,
        extractionStatus: undefined,
        extractionError: null,
        pipelineMeta: { reused: true, retriedFailed: true },
      });
      return;
    }

    if (existing?.id) {
      const { data: extMeta } = await admin
        .from('ingest_extractions')
        .select('payload')
        .eq('ingest_request_id', existing.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const extPayload = extMeta?.payload as Record<string, unknown> | undefined;
      const extractionSource =
        typeof extPayload?.extractionSource === 'string' ? extPayload.extractionSource : 'unknown';
      const extractionDurationMs =
        typeof extPayload?.durationMs === 'number' ? extPayload.durationMs : undefined;
      const priorTraceId = typeof extPayload?.traceId === 'string' ? extPayload.traceId : undefined;
      const extractionStatus =
        extPayload?.extractionStatus === 'ok' || extPayload?.extractionStatus === 'degraded'
          ? extPayload.extractionStatus
          : extractionSource === 'gemini' || extractionSource === 'openai'
            ? 'ok'
            : 'degraded';
      const extractionError =
        extPayload?.extractionError &&
        typeof extPayload?.extractionError === 'object' &&
        extPayload.extractionError !== null &&
        'code' in extPayload.extractionError &&
        'message' in extPayload.extractionError
          ? (extPayload.extractionError as { code: string; message: string; detail?: string })
          : undefined;
      const pipelineMeta =
        extPayload?.pipelineMeta && typeof extPayload.pipelineMeta === 'object'
          ? extPayload.pipelineMeta
          : undefined;

      const { data: rows } = await admin
        .from('ingest_draft_products')
        .select('external_id, name, price, currency, image, affiliate_url, merchant_url, provider, confidence')
        .eq('ingest_request_id', existing.id);

      const products = (rows ?? []).map((r) => ({
        id: r.external_id,
        name: r.name,
        price: r.price,
        currency: r.currency ?? undefined,
        provider: r.provider ?? 'unknown',
        affiliateUrl: r.affiliate_url,
        merchantUrl: r.merchant_url ?? undefined,
        image: r.image ?? undefined,
        confidence: r.confidence ?? undefined,
      }));

      const { data: ir } = await admin
        .from('ingest_requests')
        .select('source_url, platform, video_title, thumbnail, stash_score, status')
        .eq('id', existing.id)
        .single();

      const rowStatus = ir?.status ?? 'draft';
      const extractionPending = rowStatus === 'processing' && products.length === 0;

      if (rowStatus === 'processing') await admitCreate(admin, existing.id, httpTraceId);

      ingestLog('info', 'ingest.duplicate_response', {
        httpTraceId,
        ingestId: existing.id,
        extractionSource,
        extractionStatus,
        productCount: products.length,
        priorTraceId: priorTraceId ?? null,
        extractionPending,
      });

      const statusOut =
        rowStatus === 'processing' ? 'processing' : rowStatus === 'ready_for_review' ? 'ready_for_review' : 'draft';

      res.json({
        ingestId: existing.id,
        sourceUrl: ir?.source_url ?? sourceUrl,
        platform: ir?.platform ?? platform,
        videoTitle: ir?.video_title ?? undefined,
        thumbnail: ir?.thumbnail ?? undefined,
        stashScore: ir?.stash_score ?? 4.5,
        products,
        status: statusOut,
        extractionPending,
        extractionSource,
        extractionDurationMs,
        traceId: priorTraceId ?? httpTraceId,
        extractionStatus,
        extractionError: extractionError ?? null,
        pipelineMeta: pipelineMeta ?? null,
      });
      return;
    }

    const initialStatus = productAcquisition === 'manual' ? 'review_required' : 'processing';

    const { data: ingestRow, error: insErr } = preparedId ? {data:{id:preparedId},error:null} : await admin
      .from('ingest_requests')
      .insert({
        user_id: user.id,
        source_url: canonicalUrl,
        platform,
        status: initialStatus,
        stash_score: 4.5,
        video_title: videoTitle,
        thumbnail,
      })
      .select('id')
      .single();

    if (insErr || !ingestRow) {
      logger.error({ err: insErr }, 'ingest.insert_failed');
      res.status(500).json({ error: 'Could not create ingest request', detail: insErr?.message });
      return;
    }

    const ingestId = ingestRow.id as string;

    try {
      const { ensureCollectionForIngest } = await import('./collection/ingestBridge');
      const collectionId = await ensureCollectionForIngest(admin, {
        user: {
          id: user.id,
          email: user.email,
          user_metadata: user.user_metadata as Record<string, unknown>,
        },
        ingestId,
        sourceUrl: canonicalUrl,
        platform,
        title: videoTitle,
        thumbnailUrl: thumbnail,
        originType: platform === 'instagram' ? 'import_instagram' : 'url_ingest',
        qualityScore: 4.5,
        dispatchTraceId: productAcquisition === 'manual' ? undefined : httpTraceId,
        startProcessing: productAcquisition !== 'manual',
      });
      ingestLog('info', 'ingest.collection_linked', {
        httpTraceId,
        ingestId,
        collectionId,
        productAcquisition,
      });
    } catch (collErr) {
      logger.error({ err: collErr, ingestId }, 'ingest.collection_create_failed');
      res.status((collErr as {statusCode?: number}).statusCode ?? 500).json({
        error: 'Could not create collection',
        detail: (collErr as Error).message,
      });
      return;
    }

    ingestLog('info', 'ingest.created_row', {
      httpTraceId,
      ingestId,
      userId: user.id,
      platform,
      sourceHost: parsed.hostname,
      productAcquisition,
    });

    if (productAcquisition === 'manual') {
      res.json({
        ingestId,
        sourceUrl: canonicalUrl,
        platform,
        videoTitle,
        thumbnail: thumbnail ?? undefined,
        stashScore: 4.5,
        products: [],
        status: 'review_required',
        extractionPending: false,
        extractionSource: 'manual_deferred',
        extractionDurationMs: 0,
        traceId: httpTraceId,
        extractionStatus: undefined,
        extractionError: null,
        pipelineMeta: { productAcquisition: 'manual' },
      });
      return;
    }

    res.json({
      ingestId,
      sourceUrl: canonicalUrl,
      platform,
      videoTitle,
      thumbnail: thumbnail ?? undefined,
      stashScore: 4.5,
      products: [],
      status: 'processing',
      extractionPending: true,
      extractionSource: 'queued',
      extractionDurationMs: 0,
      traceId: httpTraceId,
      extractionStatus: undefined,
      extractionError: null,
      pipelineMeta: { productAcquisition: 'automatic' },
    });
  } catch (e) {
    ingestLog('error', 'ingest.unhandled', {
      message: (e as Error).message?.slice(0, 400) ?? 'unknown',
    });
    logger.error(e);
    res.status((e as {statusCode?: number}).statusCode ?? 500).json({ error: (e as Error).message ?? 'Server error' });
  }
});

if (process.env.MYSTASH_POOL_ROLE !== 'api' && getEnv('INGEST_WORKER_EMBEDDED') !== 'false') {
  void (async () => {
    await Promise.all([sharedSchemaReady.whenReady,findSchemaReady.whenReady]);
    try {
      const worker = await startEmbeddedIngestPipelineWorker();
      if (worker) trackFreeTestWorker(worker);
      if (worker) logger.info('embedded ingest-pipeline worker started');
    } catch (e) {
      logger.warn({ err: e }, 'embedded ingest worker failed to start — use npm run worker or fallback path');
    }
    // Production runs the dedicated `npm run worker:notifications` process instead.
    if (getEnv('NODE_ENV') !== 'production') {
      try {
        const { startNotificationWorker } = await import('./notifications/jobs/startNotificationWorker');
        startNotificationWorker(createSupabaseAdmin());
        logger.info('embedded notification materializer started (development only)');
      } catch (e) {
        logger.warn({ err: e }, 'embedded notification materializer failed to start');
      }
    }
    try {
      const { resolveRedisAvailability, shouldBypassBullmqEnqueue } = await import(
        './workers/redisConnection'
      );
      const available = await resolveRedisAvailability();
      if (shouldBypassBullmqEnqueue(available)) {
        logger.info('embedded product-resolve worker skipped — redis unavailable');
        return;
      }
      trackFreeTestWorker(startProductResolveWorker(createSupabaseAdmin()));
      logger.info('embedded product-resolve worker started');
      const { startProductAiReviewWorker } = await import('./ai-review/jobs/productAiReviewQueue');
      trackFreeTestWorker(startProductAiReviewWorker(createSupabaseAdmin()));
      logger.info('embedded product-ai-review worker started');
      const { startContentSourceProcessingWorker } = await import('./content-source/factory');
      trackFreeTestWorker(startContentSourceProcessingWorker(createSupabaseAdmin()));
      logger.info('embedded content-source-processing worker started');
      const { startCreatorLibrarySyncWorker } = await import('./creator-library/jobs/librarySyncWorker');
      trackFreeTestWorker(startCreatorLibrarySyncWorker(createSupabaseAdmin()));
      logger.info('embedded creator-library-sync worker started');
    } catch (e) {
      logger.warn({ err: e }, 'embedded product-resolve worker failed to start');
    }
  })();
}

trackFreeTestWorker(startAccountDeletionWorker());

export const httpServer = app.listen(PORT, HOST, () => {
  logger.info({ PORT, HOST }, 'mystash-backend listening');
});
