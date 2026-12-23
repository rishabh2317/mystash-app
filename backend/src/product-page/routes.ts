import {optionalVerifiedUserId} from '../auth/requireAuth';
import {resolveShoppingRequestCountry} from '../shopping/requestCountry';
import type { Express, Request, Response } from 'express';
import { logger } from '../logger';
import { createSupabaseAdmin } from '../supabase';
import { isValidCatalogProductId } from '../cart/domain/lifecycle';
import { createProductPageService, ProductPageServiceError } from './factory';
import type { ProductPageQuery } from './domain/types';

function queryString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function registerProductPageRoutes(app: Express): void {
  const admin=createSupabaseAdmin();
  const service = createProductPageService(admin);

  app.get('/products/:id/page', async (req: Request, res: Response) => {
    try {
      const productId = String(req.params.id ?? '').trim();
      if (!isValidCatalogProductId(productId)) {
        res.status(400).json({ error: 'Product id is required' });
        return;
      }
      const actor=await optionalVerifiedUserId(req);
      const sourceId=queryString(req.query.contentSourceId),importId=queryString(req.query.userImportId);
      let ownedSource:string|undefined;
      if(actor&&sourceId&&importId){const owned=await admin.from('user_imports').select('id').eq('id',importId).eq('user_id',actor).eq('content_source_id',sourceId).is('hidden_at',null).maybeSingle();if(!owned.error&&owned.data)ownedSource=sourceId;}
      const query: ProductPageQuery = {
        publicRead: !actor,
        publicMediaOnly: !ownedSource,
        ownedContentSourceId: ownedSource,
        country:await resolveShoppingRequestCountry(admin,req,actor),
        contentSourceId: queryString(req.query.contentSourceId),
        userImportId: queryString(req.query.userImportId),
      };
      let actions: Array<{verifiedExact?:boolean;id:string;offerId:string;merchant:string;label:string;productId:string;country:string;
        variant?:import('./domain/types').ProductPageOffer['variant']}> = [];
      if (actor && ownedSource && importId) {
        const {data,error}=await admin.rpc('find_bound_actions',{p_user:actor,p_import:importId,p_identity:productId,p_country:query.country});
        if(error) throw error;
        actions=data ?? [];
      }
      const options = { ...query, findOffersReady: actions.length > 0 };
      // Older clients continue receiving the full page. Both projections honor owner-bound Find actions.
      res.set('Cache-Control', 'private, no-store');
      const page = req.query.projection === 'offers'
        ? await service.getOffers(productId, options)
        : await service.getPage(productId, options);
      if(actions.length && importId) {
        const stored=new Map(page.offers.map(offer=>[offer.id,offer]));
        page.offers=actions.map(action=>{
          const offer=stored.get(action.offerId);
          return {id:action.id,merchant:action.merchant,action:offer?.action==='none'?'none':action.label==='Buy'?'buy':'listing',
            // Only the same stored offer or the existing exact Find decision can attest to this row.
            ...(offer?.action !== 'none' && (action.verifiedExact ?? (action.label === 'Buy' || offer?.verifiedExact))
              ? { verifiedExact: true } : {}),
            variant:action.variant ?? undefined,price:offer?.price ?? null,currency:offer?.currency ?? null,availability:offer?.availability ?? null,
            findAction:{findId:importId,productId:action.productId,country:action.country}};
        });
        if ('canShop' in page) page.canShop=page.offers.some(offer=>offer.action!=='none');
      }
      res.json(page);
    } catch (e) {
      if (e instanceof ProductPageServiceError) {
        res.status(e.statusCode).json({ error: e.message });
        return;
      }
      logger.error(e);
      res.status(500).json({ error: 'Could not load this product' });
    }
  });
}
