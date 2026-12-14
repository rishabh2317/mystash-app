import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { prepareQuery, querySynonyms } from '../search/domain/queryPrep';
import { emitSearchOps } from '../search/observability';
import { PlaceService, PlacePageChanged } from '../place/PlaceService';
import { SupabasePlaceRepository } from '../place/SupabasePlaceRepository';
import type { FacetCard } from '../place/PlaceRepository';
import { PLACE_CATEGORIES } from '../place/presentationCategories';
import { CartServiceError } from './CartService';

export type ProductKey = { id: string; stamp: string; kind: 'cart' | 'finding' };
type Tab = 'products' | 'places';
type Anchor = { id: string; stamp: string; kind: string; score: number };
type Page = { revision: string; rows: (Anchor & { card?: FacetCard })[]; stale?: boolean; needsGroups?: boolean };
type Continuation = { scope: string; revision: string; after: Anchor };
type Dependencies = {
  owner(req: Request, res: Response): Promise<string | null>;
  categories(owner: string, category: string): Promise<Record<string, string[]>>;
  products(req: Request, owner: string, keys: ProductKey[]): Promise<object>;
};
const PAGE_SIZE = 24;
const RANKING_VERSION = 1;

function signature(secret: string, data: string) {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

function readCursor(cursor: unknown, secret: string, scope: string): Continuation | null {
  if (cursor == null) return null;
  try {
    if (typeof cursor !== 'string' || cursor.length > 1024) throw Error();
    const [body, mac, extra] = cursor.split('.');
    const expected = Buffer.from(signature(secret, body));
    const actual = Buffer.from(mac ?? '');
    if (extra !== undefined || actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw Error();
    const value = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (value.scope !== scope || typeof value.revision !== 'string' || !Number.isInteger(value.after?.score)) throw Error();
    return value;
  } catch {
    throw new CartServiceError('Invalid search cursor', 400);
  }
}

function nextCursor(secret: string, scope: string, revision: string, row: Anchor) {
  const { id, stamp, kind, score } = row;
  const body = Buffer.from(JSON.stringify({ scope, revision, after: { id, stamp, kind, score } })).toString('base64url');
  return body + '.' + signature(secret, body);
}

export function registerPrivateStashSearch(app: Express, db: SupabaseClient, deps: Dependencies) {
  const places = new PlaceService(new SupabasePlaceRepository(db));
  app.post('/stash/search', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (process.env.STASH_SEARCH_ENABLED !== 'true') {
      res.sendStatus(404);
      return;
    }
    const start = Date.now();
    let tab: Tab | undefined;
    let empty: boolean | undefined;
    try {
      const owner = await deps.owner(req, res);
      if (!owner) return;
      const input = req.body;
      if (!input || !['places', 'products'].includes(input.tab) || typeof input.query !== 'string' ||
          !input.query.trim() || input.query.length > 160 || /[\u0000-\u001f]/u.test(input.query) ||
          (input.category != null && (typeof input.category !== 'string' || !input.category.trim() || input.category.length > 120))) {
        throw new CartServiceError('Invalid Stash search', 400);
      }
      tab = input.tab as Tab;
      const secret = process.env.STASH_SEARCH_CURSOR_SECRET;
      if (!secret || secret.length < 32) throw new CartServiceError('Search unavailable', 503);

      const { normalized, corrected } = prepareQuery(input.query);
      if (normalized.length > 160) throw new CartServiceError('Invalid Stash search', 400);
      const category: string | null = input.category ?? null;
      if (tab === 'places' && category !== null && !PLACE_CATEGORIES.some(c => c.key === category)) {
        throw new CartServiceError('Invalid place category', 400);
      }
      const scope = signature(secret, JSON.stringify([RANKING_VERSION, owner, tab, normalized, category]));
      const previous = readCursor(input.cursor, secret, scope);
      async function currentRevision() {
        const { data, error } = await db.rpc('stash_search_revision', { p_user: owner, p_tab: tab });
        if (error) throw error;
        return data as string | null;
      }
      // Category aliases and ranked keys must describe the same membership snapshot.
      const revision = previous?.revision ?? (tab === 'products' && category ? await currentRevision() : null);
      const args = {
        p_user: owner, p_tab: tab, p_q: normalized, p_corrected: corrected,
        p_expansion: corrected.split(' ').map(word => [word.replace(/\|/g, ' '), ...querySynonyms(word)].join('|')),
        p_category: category, p_categories: tab === 'products' && category ? await deps.categories(owner, category) : null,
        p_revision: revision, p_after: previous?.after ?? null,
      };
      async function readPage() {
        const { data, error } = await db.rpc('stash_search_page', args);
        if (error) throw error;
        return data as Page;
      }
      let page = await readPage();
      if (page.needsGroups && tab === 'places') {
        await places.listForUser(owner, { limit: 1, summary: true, facets: true });
        page = await readPage();
      }
      if (page.stale || page.needsGroups) throw new PlacePageChanged();

      const rows = page.rows.slice(0, PAGE_SIZE);
      const next = page.rows.length > PAGE_SIZE ? nextCursor(secret, scope, page.revision, rows[PAGE_SIZE - 1]) : null;
      let payload: object;
      if (tab === 'places') {
        const view = await places.hydrateSearchCards(owner, page.revision, rows.map(row => row.card!));
        payload = { ...view, nextCursor: next };
      } else {
        const keys = rows.map(({ id, kind, stamp }) => ({ id, kind: kind as ProductKey['kind'], stamp }));
        payload = { ...await deps.products(req, owner, keys), cursor: next };
      }
      if (await currentRevision() !== page.revision) throw new PlacePageChanged();
      empty = rows.length === 0;
      res.json(payload);
    } catch (error) {
      const status = error instanceof CartServiceError ? error.statusCode : error instanceof PlacePageChanged ? 409 : 503;
      const message = status === 409 ? 'Stash changed. Refresh results.' : status === 400 ? 'Invalid Stash search' : 'Search unavailable';
      res.status(status).json({ error: message });
    } finally {
      emitSearchOps('SearchQueryServed', { surface: 'private_stash', tab, empty, status: res.statusCode, durationMs: Date.now() - start });
    }
  });
}
