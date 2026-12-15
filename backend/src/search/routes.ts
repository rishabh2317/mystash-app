import { hiddenCreators } from '../user/profileVisibility';
import { createSupabaseAdmin } from '../supabase';
import { recordSearchResponse } from '../analytics/serverEvents';
import type { Express, Request, Response } from 'express';
import { optionalVerifiedUserId } from '../auth/requireAuth';
import {
  getSharedSearchService,
  SearchServiceError,
} from './factory';
import { createSearchEventConsumer } from './eventConsumer';
import { readSearchEntityType } from './domain/types';

async function optionalUserId(req: Request): Promise<string | null> {
  return optionalVerifiedUserId(req);
}

// Search projections can lag the authoritative deletion transaction.
async function publicSearchVisibility(hits: { id?: string; entityType?: string }[]) {
  const db = createSupabaseAdmin();
  const load = async (kind: 'creator' | 'collection') => {
    const ids = [...new Set(hits.flatMap((hit) => hit.entityType === kind && hit.id ? [hit.id] : []))];
    if (!ids.length) return new Set<string>();
    const query = db.from(kind === 'creator' ? 'users' : 'collections').select('id')
      .in('id', ids).is('deleted_at', null);
    const { data, error } = await (kind === 'creator'
      ? query.neq('account_status', 'DELETED')
      : query.eq('status', 'published').eq('visibility', 'public').eq('moderation_state', 'clear'));
    if (error) throw error;
    return new Set(data.map(({ id }) => String(id)));
  };
  const [creators, collections] = await Promise.all([load('creator'), load('collection')]);
  return (hit: { id?: string; entityType?: string }) => {
    if (!hit.id) return true;
    if (hit.entityType === 'creator') return creators.has(hit.id);
    if (hit.entityType === 'collection') return collections.has(hit.id);
    return true;
  };
}

/**
 * Search HTTP surface — blended query, autocomplete, telemetry, optional Recs candidates.
 * Indexing is primarily event-driven via SearchEventConsumer; admin upserts for bootstrap/dev.
 */
export function registerSearchRoutes(app: Express): void {
  const search = getSharedSearchService();
  const consumer = createSearchEventConsumer(search);

  app.get('/search', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const q = String(req.query.q ?? '');
      const userId = await optionalUserId(req);
      const presentation =
        req.query.presentation === 'typed' ? 'typed' : 'unified';
      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      const cursor = req.query.cursor ? String(req.query.cursor) : null;
      const entityType = readSearchEntityType(req.query.entity_type);
      if (entityType === null) {
        res.status(400).json({ error: 'Invalid entity_type' });
        return;
      }

      const filters: {
        creatorId?: string;
        brand?: string;
        category?: string;
        verifiedOnly?: boolean;
        recentlyPublished?: boolean;
        popular?: boolean;
        priceMin?: number;
        priceMax?: number;
      } = {};
      if (req.query.creator_id) filters.creatorId = String(req.query.creator_id);
      if (req.query.brand) filters.brand = String(req.query.brand);
      if (req.query.category) filters.category = String(req.query.category);
      if (req.query.verified === '1' || req.query.verified === 'true') {
        filters.verifiedOnly = true;
      }
      if (req.query.recent === '1' || req.query.recent === 'true') {
        filters.recentlyPublished = true;
      }
      if (req.query.popular === '1' || req.query.popular === 'true') {
        filters.popular = true;
      }
      if (req.query.price_min != null) {
        const n = Number(req.query.price_min);
        if (Number.isFinite(n)) filters.priceMin = n;
      }
      if (req.query.price_max != null) {
        const n = Number(req.query.price_max);
        if (Number.isFinite(n)) filters.priceMax = n;
      }

      const result = await search.search({
        hiddenCreators: await hiddenCreators(userId),
        q,
        userId,
        presentation,
        limit,
        cursor,
        entityType,
        filters: Object.keys(filters).length ? filters : undefined,
        lexicalOnly: req.query.lexical_only === '1',
      });
      const lanes = result.lanes;
      const visible = await publicSearchVisibility(lanes
        ? [...result.results, ...lanes.collections, ...lanes.creators]
        : result.results);
      result.results = result.results.filter(visible);
      if (lanes) {
        lanes.collections = lanes.collections.filter(visible);
        lanes.creators = lanes.creators.filter(visible);
      }
      result.matchingResultCount = Math.min(result.matchingResultCount ?? 0, result.results.length);
      result.fallbackResultCount = Math.min(result.fallbackResultCount ?? 0, result.results.length);
      if (!result.nextCursor && !result.results.length) result.zeroResult = true;
      if(!cursor&&req.headers['x-mystash-search-id']){
        result.measurementRequestId=await recordSearchResponse(createSupabaseAdmin(),req,userId,{
          results:result.results,matchingCount:result.matchingResultCount??0,fallbackCount:result.fallbackResultCount??0,
          latencyMs:result.latencyMs,retrievalMode:result.retrievalMode,filterKeys:Object.keys(filters),queryLength:q.length,
        });
      }
      res.json(result);
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get('/search/autocomplete', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const q = String(req.query.q ?? '');
      const userId = await optionalUserId(req);
      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      const result = await search.autocomplete({ q, userId, limit, hiddenCreators: await hiddenCreators(userId) });
      const visible = await publicSearchVisibility(result.suggestions);
      res.json({ ...result, suggestions: result.suggestions.filter(visible) });
    } catch (e) {
      sendError(res, e);
    }
  });

  /** Search-owned click telemetry — does not invent Engagement SoT. */
  app.post('/search/telemetry/click', async (req, res) => {
    try {
      const userId = await optionalUserId(req);
      const body = req.body as {
        query?: string;
        anonymous_id?: string;
        clicked_id?: string;
        clicked_entity_type?: 'collection' | 'creator' | 'product';
      };
      if (!body.query || !body.clicked_id || !body.clicked_entity_type) {
        res.status(400).json({
          error: 'query, clicked_id, clicked_entity_type required',
        });
        return;
      }
      search.recordClick({
        query: body.query,
        userId,
        anonymousId: body.anonymous_id ?? null,
        clickedId: body.clicked_id,
        clickedEntityType: body.clicked_entity_type,
      });
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  /**
   * One-way candidates for Recommendations.
   * Normal Search does not depend on Recs.
   */
  app.get('/search/candidates', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const q = String(req.query.q ?? '');
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const candidates = await search.candidatesForRecommendations({ q, limit });
      const visible = await publicSearchVisibility(candidates);
      res.json({ query: q, candidates: candidates.filter(visible) });
    } catch (e) {
      sendError(res, e);
    }
  });

  /**
   * Dev/bootstrap indexing — not a write-domain SoT.
   * Prefer event consumers in production.
   */
  app.post('/search/index/collection', async (req, res) => {
    try {
      await consumer.onCollectionPublishedOrUpdated(req.body);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post('/search/index/creator', async (req, res) => {
    try {
      await consumer.onCreatorUpdated(req.body);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post('/search/index/product', async (req, res) => {
    try {
      await consumer.onProductUpsert(req.body);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.delete('/search/index/:entityType/:id', async (req, res) => {
    try {
      const entityType = req.params.entityType as 'collection' | 'creator' | 'product';
      if (!['collection', 'creator', 'product'].includes(entityType)) {
        res.status(400).json({ error: 'entityType must be collection|creator|product' });
        return;
      }
      await search.deleteEntity(entityType, req.params.id);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });
}

function sendError(res: Response, e: unknown): void {
  if (e instanceof SearchServiceError) {
    res.status(e.statusCode).json({ error: e.message });
    return;
  }
  res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
}
