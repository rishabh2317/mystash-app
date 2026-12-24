import {discoveryDestination,storedBrandEvidence} from './discoveryDestination';
import {resolveShoppingRequestCountry} from './requestCountry';
import { UUID } from '../analytics/contracts';
import { requestMeasurement } from '../analytics/context';
import { recordOutboundObservation } from '../analytics/serverEvents';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { logger } from '../logger';
import { optionalVerifiedUserId } from '../auth/requireAuth';
import { createCatalogService } from '../catalog/factory';
import { createDiscoveredProductService } from '../discovered/factory';
import { createEngagementService } from '../engagement/factory';
import type { CatalogProduct } from '../product-intelligence/domain/types';
import { resolveMerchantRegion } from '../merchant-pricing/MerchantRegionResolver';
import { AffiliateService } from './AffiliateService';
import { getAffiliateConfig } from './affiliateConfig';
import { ShoppingResolver, type ShoppingResolution } from './ShoppingResolver';
import {
  discoveredShoppingSource,
  findStoredShoppingDestination,
  listStoredShoppingDestinations,
} from './storedDestinations';
import { validHttpUrl } from './urlValidation';
import { resolveRedirectAttribution } from './redirectAttribution';

export async function watchProductTag(admin: SupabaseClient, collection: string, productId: string, rowId: string, video?: string) {
  // Watch rows use the same publication order as the collection's included tags.
  let query = admin.from('video_products')
    .select('sort_order,videos!inner(collection_id)').eq('id',rowId)
    .eq('videos.collection_id',collection).eq('catalog_product_id', productId);
  if (video) query=query.eq('video_id',video);
  const {data:row,error:rowError}=await query.maybeSingle();
  const { data: match, error: tagError } = row && Number.isInteger(row.sort_order)
    ? await admin.from('collection_product_tags').select('id').eq('collection_id',collection)
        .eq('catalog_product_id',productId).eq('sort_order',row.sort_order)
        .eq('tag_status','published').eq('visibility','visible').eq('include_in_publish',true)
        .is('deleted_at',null).maybeSingle()
    : {data:null,error:null};
  return {match,error:rowError || tagError};
}

function queryString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function headerString(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function wantsJson(req: Request): boolean {
  const format = queryString(req.query.format)?.toLowerCase();
  if (format === 'json') return true;
  const accept = headerString(req.headers.accept) ?? '';
  return accept.includes('application/json') && !accept.includes('text/html');
}

async function authenticatedUserId(req: Request): Promise<string | null> {
  return optionalVerifiedUserId(req);
}



async function redirectCatalog(
  req: Request,
  res: Response,
  admin: SupabaseClient,
  engagement: ReturnType<typeof createEngagementService>,
  product: CatalogProduct,
  destination: ShoppingResolution,
  requestedProductId: string,
  country: string,
  userId: string | null,
  creatorTag?: string,
): Promise<void> {
  const attribution = await resolveRedirectAttribution(admin, {
    productId: product.id, collectionId: queryString(req.query.collectionId),
    tagId: creatorTag ?? queryString(req.query.tagId), videoId: queryString(req.query.videoId), userId,
  }).catch(() => ({ collectionId: null, tagId: null, creatorId: null, videoId: null }));
  const { collectionId, creatorId, videoId } = attribution;
  const collectionProductTagId = attribution.tagId;

  const platform =
    queryString(req.query.platform) ?? headerString(req.headers['sec-ch-ua-platform']) ?? null;
  const timestamp = new Date().toISOString();
  const suppliedEventId=queryString(req.query.eventId);
  const eventId=suppliedEventId&&UUID.test(suppliedEventId)?suppliedEventId:randomUUID();
  const analytics = {
    productId: product.id,
    requestedProductId,
    creatorId,
    videoId,
    collectionId,
    collectionProductTagId,
    authenticated: Boolean(userId),
    destinationHost: new URL(destination.url).hostname,
    shoppingProvider: destination.shoppingProvider,
    affiliateProvider: destination.affiliateProvider,
    timestamp,
    platform,
    country,
    eventId,
  };

  logger.info(analytics, 'shopping.redirect.started');

  const measurementRequested=!!req.headers['x-mystash-session'];
  const clickRow={
    event_id: eventId,
    catalog_product_id: product.id,
    video_id: videoId,
    creator_id: creatorId,
    user_id: userId,
    destination_url: new URL(destination.url).origin,
    destination_type: destination.destinationType,
    shopping_provider: destination.shoppingProvider,
    affiliate_provider: destination.affiliateProvider,
    platform,
    country,
    created_at: timestamp,
  };
  const {error}=await admin.rpc('analytics_record_legacy_click',{p_user_id:userId,p_revision:requestMeasurement(req)?.revision??null,p_row:clickRow});
  if (error) {
    logger.error({ ...analytics, error: error.message }, 'shopping.redirect.analytics_failed');
  }

  try {
    await engagement.recordMerchantClicked({
      eventId,
      measurementRequested,
      actorUserId: userId,
      catalogProductId: product.id,
      collectionId,
      collectionProductTagId,
      creatorId,
      destinationUrl: destination.url,
      destinationType: destination.destinationType,
      shoppingProvider: destination.shoppingProvider,
      affiliateProvider: destination.affiliateProvider,
      platform,
      country,
      occurredAt: timestamp,
    });
  } catch (e) {
    logger.error(
      {
        ...analytics,
        error: e instanceof Error ? e.message : String(e),
      },
      'shopping.redirect.engagement_failed',
    );
  }

  await recordOutboundObservation(admin,req,userId,{productId:product.id,namespace:'catalog',collectionId,
    destinationKind:destination.destinationType,affiliate:!!destination.affiliateProvider});
  logger.info(analytics, 'shopping.redirect.completed');
  if (wantsJson(req)) {
    res.json({
      url: destination.url,
      merchantName: destination.merchantName ?? product.merchant ?? null,
      country,
    });
    return;
  }
  res.redirect(302, destination.url);
}

export function createProductRedirectHandler(admin: SupabaseClient) {
  const catalog = createCatalogService(admin);
  const discovered = createDiscoveredProductService(admin);
  const engagement = createEngagementService(admin);
  const resolver = new ShoppingResolver(new AffiliateService(getAffiliateConfig()));

  return async (req: Request, res: Response): Promise<void> => {
    const productId = req.params.id;
    const offerId = queryString(req.query.offerId);
    const actor = await authenticatedUserId(req);
    const country = await resolveShoppingRequestCountry(admin,req,actor);
    const creatorOffer = req.query.creatorOffer === '1';
    const product = await catalog.resolveActiveProduct(productId);
    if (creatorOffer && (!product || product.status === 'HIDDEN')) {
      res.status(404).json({error:'Creator link unavailable.'}); return;
    }
    if (product && product.status !== 'HIDDEN') {
      const collection = queryString(req.query.collectionId);
      let tag = queryString(req.query.tagId);
      if (creatorOffer && (offerId || !collection || !UUID.test(collection) || req.get('x-mystash-surface') === 'find')) {
        res.status(400).json({error:'Open the product from its collection.'}); return;
      }
      if (collection && UUID.test(collection) && !offerId && req.get('x-mystash-surface') !== 'find') {
        if (tag && !UUID.test(tag)) {res.status(400).json({error:'Invalid product tag.'}); return;}
        const rowId = queryString(req.query.videoProductId);
        if (creatorOffer && rowId) {
          const video = queryString(req.query.videoId);
          if (!video || !UUID.test(video) || !UUID.test(rowId)) {
            res.status(400).json({error:'Invalid video product.'}); return;
          }
          const {match,error} = await watchProductTag(admin,collection,productId,rowId,video);
          if (error || !match || (tag && tag !== match.id)) {
            res.status(error ? 503 : 404).json({error:'Creator link unavailable.'}); return;
          }
          tag = match.id;
        }
        const lookup = admin.rpc('creator_product_destination',{
          p_collection:collection,p_product:product.id,p_tag:tag
        });
        // Restrict before maybeSingle: the RPC can also return null rows for other tags.
        const {data,error} = await (tag ? lookup.eq('tag_id',tag) : lookup)
          .maybeSingle<{destination:string|null;tag_id:string}>();
        if (error || (creatorOffer && !data) || (data && !validHttpUrl(data.destination))) {
          res.status(error ? 503 : 404).json({error:'Creator link unavailable.'}); return;
        }
        if (data?.destination) {
          res.set('Cache-Control','no-store');
          await redirectCatalog(req,res,admin,engagement,product,{
            url:data.destination, destinationType:'affiliate',shoppingProvider:'creator',
            affiliateProvider:'creator',merchantName:product.merchant
          },productId,country,actor,data.tag_id);
          return;
        }
      }
      const destination = resolver.resolve(product, { offerId, country });
      if (!destination && !offerId) {
        const fallback=discoveryDestination({name:product.name,brand:product.brand,country,evidence:storedBrandEvidence(product)});
        if(fallback){await recordOutboundObservation(admin,req,actor,{productId:product.id,namespace:'catalog',destinationKind:fallback.kind,affiliate:false});if(wantsJson(req))res.json({url:fallback.url,merchantName:fallback.label,country});else res.redirect(302,fallback.url);return;}
      }
      if (!destination) {
        res.status(404).json({ error: 'No shopping destination is available for this product' });
        return;
      }
      await redirectCatalog(req, res, admin, engagement, product, destination, productId,country,actor);
      return;
    }

    const imported = await discovered.getById(productId);
    if (!imported || imported.internalStatus !== 'ACTIVE') {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const source = discoveredShoppingSource(imported);
    const dest = offerId
      ? findStoredShoppingDestination(source, offerId, country)
      : listStoredShoppingDestinations(source,country)[0] ?? null;
    if(!dest){
      const fallback=!offerId?discoveryDestination({name:imported.name,brand:imported.brand,country,evidence:storedBrandEvidence(imported)}):null;
      if(fallback){await recordOutboundObservation(admin,req,actor,{productId:imported.id,namespace:'discovered',destinationKind:fallback.kind,affiliate:false});if(wantsJson(req))res.json({url:fallback.url,merchantName:fallback.label,country});else res.redirect(302,fallback.url);return;}
      res.status(404).json({error:'No shopping destination is available for this product'});return;
    }
    const baseUrl = dest.url;
    const regional = dest
      ? resolveMerchantRegion({ url: dest.url, regionalUrls: dest.regionalUrls }, country)
      : { url: validHttpUrl(baseUrl) ?? '', usedRegional: false };
    const listing = validHttpUrl(regional.url);
    if (!listing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    await recordOutboundObservation(admin,req,actor,{productId:imported.id,namespace:'discovered',
      destinationKind:'listing',affiliate:false});
    logger.info({ productId, offerId, destinationHost: new URL(listing).hostname, country }, 'shopping.redirect.listing');
    if (wantsJson(req)) {
      res.json({
        url: listing,
        merchantName: dest?.merchant ?? imported.merchant ?? null,
        country,
      });
      return;
    }
    res.redirect(302, listing);
  };
}
