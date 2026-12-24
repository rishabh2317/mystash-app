import { studioVideoMetadata, videoPoster } from './manualIngest';
import { studioVideo } from './pipeline/studioVideo';
import { withOperation, linkOperation } from './finops/meter';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import { createCartItemRemapPort, createCartService } from './cart/factory';
import { createCatalogService } from './catalog/factory';
import { composeCollectionTagRemaps } from './catalog/ports';
import { createCollectionTagRemapPort } from './collection/catalogRemap';
import { createCollectionService } from './collection/factory';
import {
  ensureCollectionLinkedToIngest,
} from './collection/ingestBridge';
import { logger } from './logger';
import {
  getNotificationEmitter,
  publishFailedEvent,
  publishSucceededEvent,
} from './notifications/producers';
import { detectPlatform, extractYouTubeVideoId } from './pipeline/detect';
import { transformToEmbedUrl } from './pipeline/embed';
import { getProductIntelligenceConfig } from './product-intelligence/config';
import { enqueueProductResolve } from './product-intelligence/jobs/productResolveQueue';
import { resolveSelectedDraftProducts } from './publishResolveDrafts';
import {
  assertIndependentVideoAndCollectionIds,
  buildVideoProductInserts,
  type VideoProductInsertDraft,
} from './publishVideoProjection';
import { validHttpUrl } from './shopping/urlValidation';
import { requireAuthUser } from './auth/requireAuth';
import { createSupabaseAdmin } from './supabase';
import { assertPersistedCollectionLink, assertPublishCollectionAccess, createPublishGuard, finalizedPublishResponse, finalizePublication, publishCollectionOnce } from './publishLifecycle';
import { isPublishSurfaceTag } from './collection/domain/types';
import { createUserService } from './user/factory';
import { acquirePublicationLease, type PublicationLease } from './publicationLease';

const beginPublish = createPublishGuard();

export async function handlePublishIngest(req: Request, res: Response): Promise<void> {
  try {
    const user = await requireAuthUser(req, res, { requireVerifiedEmail: true });
    if (!user) return;
    await withOperation({id:crypto.randomUUID(),userId:user.id,kind:'create',action:'publish'},
      () => publishForUser(req,res,user));
  } catch (error) {
    res.status(500).json({error:'Publication unavailable'});
  }
}

async function publishForUser(req: Request, res: Response,
  user: NonNullable<Awaited<ReturnType<typeof requireAuthUser>>>): Promise<void> {
  let attempt: { ingestId: string; userId: string; collectionId: string | null } | null = null;
  let release: (() => void) | null = null;
  let lease: PublicationLease | null = null;
  try {
    const body = req.body as {
      ingest_id?: string;
      selected_product_ids?: string[];
      source_url?: string;
      platform?: string;
      watch_url?: string;
      video_title?: string;
      caption?: string;
      reject_all?: boolean;
    };

    const ingestId = body.ingest_id?.trim();
    if (!ingestId) {
      res.status(400).json({ error: 'ingest_id required' });
      return;
    }
    release = beginPublish(`${user.id}:${ingestId}`);
    if (!release) {
      res.status(409).json({ error: 'This draft is already being finalized. Wait, then retry the same draft.' });
      return;
    }

    lease = await acquirePublicationLease(createSupabaseAdmin(), ingestId, user.id);
    const admin = createSupabaseAdmin(lease.fetch);
    const collectionService = createCollectionService(admin);
    const cartService = createCartService(admin);
    const catalogService = createCatalogService(
      admin,
      composeCollectionTagRemaps(
        createCollectionTagRemapPort(collectionService),
        createCartItemRemapPort(cartService),
      ),
    );

    const { data: ingest, error: ingErr } = await admin
      .from('ingest_requests')
      .select(
        'id, user_id, source_url, platform, status, watch_url, video_title, thumbnail, stash_score, collection_id, video_id',
      )
      .eq('id', ingestId)
      .maybeSingle();

    if (ingErr || !ingest || ingest.user_id !== user.id) {
      res.status(404).json({ error: 'Ingest not found' });
      return;
    }

    await linkOperation(ingestId);
    const finalized = finalizedPublishResponse(ingest, Boolean(body.reject_all));
    if (finalized) {
      res.status(finalized.status).json(finalized.body);
      return;
    }

    const authUser = {
      id: user.id,
      email: user.email,
      user_metadata: user.user_metadata as Record<string, unknown>,
    };

    if (body.reject_all) {
      const { error: rejectError } = await admin
        .from('ingest_requests')
        .update({ status: 'rejected', updated_at: new Date().toISOString() })
        .eq('id', ingestId).select('id').single();
      if (rejectError) {
        res.status(500).json({ error: 'Could not discard the draft. Please retry.' });
        return;
      }

      if (ingest.collection_id) {
        try {
          await collectionService.reject({
            collectionId: String(ingest.collection_id),
            userId: user.id,
          });
        } catch (e) {
          logger.warn({ err: e, ingestId }, 'publish.collection_reject_failed');
        }
      }

      await admin.from('moderation_actions').insert({
        ingest_request_id: ingestId,
        user_id: user.id,
        action: 'reject_all',
        meta: {},
      });
      res.json({ ok: true });
      return;
    }

    if (ingest.status === 'failed' || ingest.status === 'processing') {
      res.status(409).json({
        error:
          ingest.status === 'failed'
            ? 'This ingest failed. Retry the source URL from Create — do not publish a failed Collection.'
            : 'Extraction is still running. Wait until review is ready before publishing.',
      });
      return;
    }

    const selected = body.selected_product_ids ?? [];
    if (selected.length < 1) {
      res.status(400).json({ error: 'Select at least one product to publish' });
      return;
    }
    attempt = {
      ingestId,
      userId: user.id,
      collectionId: (ingest.collection_id as string | null) ?? null,
    };

    let resolveResult: Awaited<ReturnType<typeof resolveSelectedDraftProducts>>;
    try {
      resolveResult = await resolveSelectedDraftProducts(admin, ingestId, selected);
    } catch (e) {
      logger.error({ err: e, ingestId }, 'publish.draft_load_failed');
      res.status(500).json({ error: 'Could not load draft products' });
      return;
    }

    const { drafts, totalDraftRows } = resolveResult;

    if (resolveResult.unmatchedSelectedIds.length && drafts.length) {
      res.status(409).json({error:'Product selection changed. Reopen this draft.'}); return;
    }
    if (!drafts.length) {
      const detail =
        totalDraftRows === 0
          ? 'No products are saved for this ingest in the database. Re-open the item from Create → Your drafts, or run extraction / manual fetch again.'
          : `This ingest has ${totalDraftRows} saved product(s), but none of the IDs sent from the app matched their external_id. Reload the review screen or reopen the draft.`;
      logger.warn(
        {
          ingestId,
          selectedCount: selected.length,
          totalDraftRows,
          unmatchedCount: resolveResult.unmatchedSelectedIds.length,
        },
        'publish.no_matching_drafts',
      );
      res.status(400).json({ error: 'No matching draft products', detail });
      return;
    }

    const manual = ingest.platform === 'collection';
    if(manual && drafts.some(d=>d.creator_state?.startsWith('pending_') || !d.catalog_product_id || d.resolution_status==='UNRESOLVED')){
      res.status(409).json({error:'Complete or remove unfinished products before publishing.'});return;
    }
    const watch = manual && typeof body.watch_url === 'string' ? body.watch_url.trim() : '';
    const identity = studioVideo(watch);
    if (manual && !identity) {
      res.status(400).json({ error: 'Add a YouTube video or Instagram Reel before publishing.' });
      return;
    }
    const sourceUrl = identity?.canonicalUrl ?? (ingest.source_url as string);
    const platform = identity?.platform ?? ((ingest.platform as string) || detectPlatform(sourceUrl));
    const noVideo = platform === 'collection';
    const ytId = platform === 'youtube' ? extractYouTubeVideoId(sourceUrl) : null;
    const requestedTitle = typeof body.video_title === 'string' ? body.video_title.trim().slice(0, 200) : '';
    const savedTitle = (ingest.video_title as string | null)?.trim();
    const sameVideo = manual && ingest.watch_url === sourceUrl;
    const savedPoster = sameVideo ? videoPoster(ingest.thumbnail, platform) : undefined;
    const preview = manual && (!requestedTitle || !savedPoster) ? await studioVideoMetadata(sourceUrl) : null;
    const videoTitle = manual
      ? requestedTitle || (sameVideo && savedTitle !== 'My collection' && !drafts.some(d => d.name === savedTitle) && savedTitle)
        || preview?.title || (ytId ? 'YouTube video' : 'Instagram Reel')
      : savedTitle || drafts[0]!.name;
    const thumb =
      (manual ? savedPoster || preview?.thumbnail : ingest.thumbnail as string) ||
      (ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : manual ? '' : 'https://picsum.photos/seed/publish/640/1136');
    const embedUrl = noVideo ? null : transformToEmbedUrl(sourceUrl, platform) ?? sourceUrl;
    const first = drafts[0]!;
    const meta = user.user_metadata as Record<string, string | undefined>;
    const handle =
      (meta?.preferred_username as string) ||
      (meta?.user_name as string) ||
      user.email?.split('@')[0] ||
      'curator';

    for (const d of drafts) {
      if (!String(d.name ?? '').trim()) {
        res.status(400).json({ error: 'Invalid draft product: missing name' });
        return;
      }
    }

    let collectionId: string;
    try {
      collectionId = await ensureCollectionLinkedToIngest(admin, {
        user: authUser,
        ingestId,
        sourceUrl,
        // A recovered Studio draft retains its creator origin. Attach its video below.
        platform: manual ? 'collection' : platform,
        title: videoTitle,
        thumbnailUrl: thumb,
        existingCollectionId: (ingest.collection_id as string) ?? null,
        statusHint: 'ready_for_review',
      });
      await assertPersistedCollectionLink(admin, ingestId, collectionId);
      // Creation+link is atomic in the DB. If a prior request stopped before
      // attaching media, repair that checkpoint on the same Collection identity.
      const aggregate = await collectionService.getAggregate(collectionId);
      const primary = aggregate?.media.find(m => m.isPrimary);
      if (manual && primary && primary.canonicalUrl !== sourceUrl) {
        res.status(409).json({error:'This draft already has a video. Retry with the same video.'}); return;
      }
      if (manual && aggregate?.collection.status !== 'published') {
        const {error} = await admin.from('collections').update({
          title: videoTitle, hero_thumbnail_url: thumb || null,
          ...(typeof body.caption === 'string' ? { caption: body.caption.trim().slice(0, 800) } : {}),
        })
          .eq('id',collectionId).eq('creator_id',user.id);
        if (error) throw error;
      }
      if (!noVideo && aggregate && !aggregate.media.some((media) => media.isPrimary) && aggregate.collection.status !== 'published') {
        await collectionService.attachPrimaryExternalSource({ collectionId, userId: user.id,
          sourceUrl, embedUrl, thumbnailUrl: thumb, title: videoTitle,
          sourceProvider: platform === 'unknown' ? 'web' : platform });
      }
    } catch (e) {
      logger.error({ err: e, ingestId }, 'publish.collection_ensure_failed');
      res.status(500).json({ error: 'Could not prepare collection', detail: (e as Error).message });
      return;
    }
    attempt.collectionId = collectionId;

    let publishedCollection;
    try {
      publishedCollection = await publishCollectionOnce(drafts.map((d) => d.external_id), {
        read: async () => {
          const aggregate = await collectionService.getAggregate(collectionId);
          if (aggregate) {
            assertPublishCollectionAccess(aggregate.collection, user.id);
            if (aggregate.collection.status === 'published') await createUserService(admin).assertCanCreateCollections(user.id);
          }
          return aggregate ? { collection: aggregate.collection,
            selected: aggregate.tags.filter(isPublishSurfaceTag).flatMap((tag) => tag.externalId ? [tag.externalId] : []) } : null;
        },
        sync: async () => {
          try {
            const { syncCollectionFromIngestDrafts } = await import('./collection/ingestBridge');
            await syncCollectionFromIngestDrafts(admin, { ingestId, collectionId, status: 'ready_for_review',
              creatorOrder: manual ? drafts.map(d => d.external_id) : undefined,
              title: videoTitle, thumbnailUrl: thumb });
          } catch (e) {
            logger.warn({ err: e, ingestId, collectionId }, 'publish.collection_tag_sync_failed');
            throw e;
          }
        },
        publish: () => collectionService.publish({ collectionId, userId: user.id, user: authUser,
          visibility: 'public', includeExternalIds: selected }),
      });
    } catch (e) {
      const msg = (e as Error).message ?? 'Publish failed';
      const code = (e as { statusCode?: number }).statusCode ?? 400;
      res.status(code).json({ error: msg });
      return;
    }

    const newVideoId = crypto.randomUUID();
    const backgroundResolve = getProductIntelligenceConfig().backgroundResolve;

    const catalogIds = [
      ...new Set(
        drafts.map((d) => d.catalog_product_id).filter((id): id is string => !!id),
      ),
    ];
    type CatalogRow = {
      id: string;
      name: string;
      price: string | null;
      image_url: string | null;
      merchant: string | null;
      merchant_url: string | null;
      preferred_shopping_url: string | null;
      shopping_provider: string | null;
      verification_status: string | null;
    };
    const catalogById = new Map<string, CatalogRow>();
    if (catalogIds.length) {
      const { data: cats } = await admin
        .from('catalog_products')
        .select(
          'id, name, price, image_url, merchant, merchant_url, preferred_shopping_url, shopping_provider, verification_status',
        )
        .in('id', catalogIds);
      for (const c of cats ?? []) {
        catalogById.set(String((c as CatalogRow).id), c as CatalogRow);
      }
    }

    const productDrafts: VideoProductInsertDraft[] = [];
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i]!;
      let cat: CatalogRow | undefined = d.catalog_product_id
        ? catalogById.get(d.catalog_product_id)
        : undefined;

      if (!cat) {
        try {
          const created = await catalogService.ensureUnresolvedPlaceholder({
            draftId: d.id,
            name: d.name,
            imageUrl: d.image,
            merchantUrl: d.merchant_url,
            price: d.price,
          });
          cat = {
            id: created.id,
            name: created.name,
            price: created.price,
            image_url: created.imageUrl,
            merchant: created.merchant,
            merchant_url: created.merchantUrl,
            preferred_shopping_url: created.preferredShoppingUrl,
            shopping_provider: created.shoppingProvider,
            verification_status: created.verificationStatus,
          };
        } catch (e) {
          res.status(500).json({
            error: 'Could not persist catalog product',
            detail: e instanceof Error ? e.message : String(e),
          });
          return;
        }
        catalogById.set(cat.id, cat);
        await admin
          .from('ingest_draft_products')
          .update({
            catalog_product_id: cat.id,
            resolution_status: 'UNRESOLVED',
          })
          .eq('id', d.id);
        d.catalog_product_id = cat.id;
        d.resolution_status = 'UNRESOLVED';
      }

      const merchantUrl = validHttpUrl(cat.merchant_url) ?? validHttpUrl(d.merchant_url);
      const preferredShoppingUrl =
        validHttpUrl(cat.preferred_shopping_url) ?? merchantUrl;
      if (!manual && merchantUrl && !validHttpUrl(cat.preferred_shopping_url)) {
        await catalogService.applyShoppingProjection(cat.id, {
          preferredShoppingUrl,
          shoppingProvider: cat.shopping_provider ?? 'merchant',
        });
        cat.preferred_shopping_url = preferredShoppingUrl;
        cat.shopping_provider = cat.shopping_provider ?? 'merchant';
      }

      const resolutionStatus =
        cat.verification_status === 'VERIFIED' ||
        cat.verification_status === 'UNVERIFIED' ||
        cat.verification_status === 'UNRESOLVED'
          ? cat.verification_status
          : 'UNRESOLVED';

      productDrafts.push({
        name: manual ? d.name : cat.name,
        price: manual ? d.price || '—' : cat.price || d.price || '—',
        image: manual ? d.image || '' : cat.image_url || d.image || 'https://picsum.photos/seed/vp/400/400',
        merchant_url: merchantUrl,
        affiliate_url: null,
        provider: manual ? 'creator_studio' : cat.merchant || d.provider || 'catalog',
        sort_order: i,
        catalog_product_id: cat.id,
        resolution_status: resolutionStatus,
      });
    }

    // The database transaction chooses/reuses the feed video identity.
    const videoRow = {
      url: sourceUrl,
      thumbnail: thumb,
      creator_name: handle,
      stash_score: Number(publishedCollection.qualityScore ?? ingest.stash_score) || 4.5,
      product_name: first.name,
      embed_url: embedUrl,
      video_title: videoTitle,
      curator_id: `@${handle}`,
      collection_id: collectionId,
    };

    const productInserts = buildVideoProductInserts(newVideoId, productDrafts);
    const finalizedProjection = await finalizePublication(admin, ingestId, collectionId,
      noVideo ? null : { ...videoRow, id: newVideoId }, productInserts);
    const { videoId, products: inserted } = finalizedProjection;
    if (videoId) assertIndependentVideoAndCollectionIds(videoId, collectionId);

    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i]!;
      const row = inserted.find((product) => product.sort_order === i);
      if (
        row &&
        (d.resolution_status === 'UNRESOLVED' || !d.catalog_product_id) &&
        backgroundResolve
      ) {
        try {
          await enqueueProductResolve({
            draftId: d.id,
            ingestId,
            videoProductId: String(row.id),
          });
        } catch (e) {
          logger.warn({ err: e, draftId: d.id }, 'publish.enqueue_resolve_failed');
        }
      }
    }

    await getNotificationEmitter().emitSafely(
      publishSucceededEvent({
        collectionId,
        userId: user.id,
        publishedAt: publishedCollection.publishedAt ?? new Date().toISOString(),
        collectionTitle: publishedCollection.title ?? (ingest.video_title as string | null),
      }),
    );

    res.json({ ok: true, videoId, collectionId });
  } catch (e) {
    res.status((e as { statusCode?: number }).statusCode ?? 500).json({ error: (e as Error).message ?? 'Server error' });
  } finally {
    try { await lease?.release(); }
    catch (e) { logger.warn({ err: e }, 'publish.lease_release_failed'); }
    release?.();
    // Client-correctable 4xx responses are shown inline and are not notified.
    if (attempt && res.statusCode >= 500) {
      await getNotificationEmitter().emitSafely(
        publishFailedEvent({ ...attempt, failedAt: new Date().toISOString() }),
      );
    }
  }
}
