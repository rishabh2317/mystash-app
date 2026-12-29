import { runningFindBuild } from './release';
import {registerProductImageRoute} from '../../media-lifecycle/routes';
import {resolveCountryCode} from '../../merchant-pricing/country';
import {resolveShoppingRequestCountry} from '../../shopping/requestCountry';
import type { Express, Request, Response } from 'express';
import { sendAuthError } from '../../auth/requireAuth';
import { createSupabaseAdmin } from '../../supabase';
import { getEnv } from '../../env';
import { supabaseUserImportAuthenticator, type UserImportAuthenticator } from '../routes';
import { createUserImportService } from '../factory';
import { UserImportServiceError, type UserImportService } from '../UserImportService';
import { parseIntent, ShareError } from '../share/contracts';
import { shareAcceptanceStore, type ShareAcceptanceStore } from '../share/service';
import { createShareReviewService } from '../share/reviewService';
import { FindQueryService, findId } from './queryService';
import {recordFindResultAction} from '../../analytics/serverEvents';

export type FindRouteDependencies = {
  authenticate: UserImportAuthenticator;
  shoppingCountry?:(req:Request, verifiedUserId:string)=>Promise<string>;
  queries: Pick<FindQueryService, 'list' | 'counts' | 'batch' | 'detail' | 'resultAction' | 'sourceSummaries' | 'sourceResults'> & Partial<Pick<FindQueryService,'privateFindings'|'saveFinding'|'resolveListing'|'removeFinding'|'findingShopping'>>;
  imports: Pick<UserImportService, 'retry' | 'delete'>;
  intents: Pick<ShareAcceptanceStore, 'updateIntent'>;
  suggestions: ReturnType<typeof createShareReviewService>;
  suggestionsEnabled: () => boolean;
  intentEnabled: () => boolean;
  measureAction?:(user:string,req:Request,id:string,kind:'product'|'place',restore:boolean)=>Promise<void>;
};
function body(req: Request, allowed: string[]): Record<string, unknown> {
  const value = req.body ?? {};
  if (typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) throw new ShareError('invalid_find_action');
  return value;
}

/** Find reads and membership actions have no dependency on capture or suggestion switches. */
export function registerFindHandlers(app: Pick<Express, 'get' | 'post' | 'patch' | 'delete'>, deps: FindRouteDependencies): void {
  const route = (action: (userId: string, req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const auth = await deps.authenticate(req);
      if (!auth) { res.status(401).json({ error: 'authentication_required' }); return; }
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(await action(auth.userId, req));
    } catch (error) {
      if (sendAuthError(res, error)) return;
      const status = error instanceof ShareError ? error.status : error instanceof UserImportServiceError ? error.statusCode : 503;
      res.status(status).json({ error: error instanceof ShareError ? error.code : status === 404 ? 'find_not_found' : status === 409 ? 'find_action_unavailable' : 'find_unavailable' });
    }
  };
  const resultAction=async(user:string,req:Request,kind:'product'|'place',restore:boolean,expected:unknown,candidate?:string)=>{
    const id=findId(req.params.findId),result=await deps.queries.resultAction(user,id,kind,findId(req.params.resultId),restore,expected,candidate);
    try{await deps.measureAction?.(user,req,id,kind,restore);}catch{/* Measurement must not change saving or removal. */}return result;
  };
  app.get('/finds', route((user, req) => deps.queries.list(user, req.query, deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined)));
  app.post('/finds/:findId/products/:resultId/listing',route(async (user,req)=>{const input=body(req,['actionId']);if(!deps.queries.resolveListing)throw new ShareError('listing_not_found',404);return deps.queries.resolveListing(user,findId(req.params.findId),findId(req.params.resultId),String(input.actionId),deps.shoppingCountry ? await deps.shoppingCountry(req,user) : resolveCountryCode({}));}));
  app.post('/finds/private-products/:resultId/shopping',route((user,req)=>{body(req,[]);if(!deps.queries.findingShopping)throw new ShareError('shopping_unavailable',404);return deps.queries.findingShopping(user,findId(req.params.resultId),deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined);}));
  app.delete('/finds/private-products/:resultId',route((user,req)=>{body(req,[]);if(!deps.queries.removeFinding)throw new ShareError('find_unavailable',503);return deps.queries.removeFinding(user,findId(req.params.resultId));}));
  app.get('/finds/private-products',route((user,req)=>{if(!deps.queries.privateFindings)throw new ShareError('find_unavailable',503);return deps.queries.privateFindings(user, deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined);}));
  app.post('/finds/:findId/private-products/:resultId',route((user,req)=>{const input=body(req,['saved']);if(typeof input.saved!=='boolean'||!deps.queries.saveFinding)throw new ShareError('invalid_find_action');return deps.queries.saveFinding(user,findId(req.params.findId),findId(req.params.resultId),input.saved);}));
  app.get('/finds/counts', route(user => deps.queries.counts(user)));
  app.get('/finds/sources', route((user, req) => deps.queries.sourceSummaries(user, req.query, deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined)));
  app.get('/finds/:findId/source-results', route((user, req) => deps.queries.sourceResults(user, findId(req.params.findId), req.query, deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined)));
  app.post('/finds/batch', route((user, req) => deps.queries.batch(user, body(req, ['ids']).ids, deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined)));
  app.get('/finds/:findId', route(async (user, req) => {
    const detail=await deps.queries.detail(user, findId(req.params.findId), deps.shoppingCountry ? ()=>deps.shoppingCountry!(req,user) : undefined);
    return {...detail,capabilities:{intent:deps.intentEnabled(),suggestions:deps.suggestionsEnabled()&&detail.sourceType!=='image'}};
  }));
  app.delete('/finds/:findId', route(async (user, req) => {
    body(req, []); const id=findId(req.params.findId),detail=await deps.queries.detail(user,id);
    await deps.imports.delete(user,id); return { ok: true,...(detail.sourceType==='image'?{mediaDeletion:'pending'}:{}) };
  }));
  app.post('/finds/:findId/retry', route(async (user, req) => {
    const { kind } = body(req, ['kind']);
    if (kind !== 'extraction' && kind !== 'saving') throw new ShareError('invalid_retry_kind');
    await deps.imports.retry(user, findId(req.params.findId), kind); return { ok: true, kind };
  }));
  for (const [segment, kind] of [['products', 'product'], ['places', 'place']] as const) {
    app.delete(`/finds/:findId/${segment}/:resultId`, route((user, req) => {
      const input = body(req, kind === 'product' ? ['expectedIdentity'] : []); return resultAction(user,req,kind,false,input.expectedIdentity);
    }));
    app.post(`/finds/:findId/${segment}/:resultId/restore`, route((user, req) => {
      const input = body(req, kind === 'product' ? ['expectedIdentity'] : []); return resultAction(user,req,kind,true,input.expectedIdentity);
    }));
  }
  const selected = (restore: boolean) => route((user, req) => {
    const input = body(req, ['expectedIdentity']);
    const candidate = req.params.candidateKey;
    if (typeof candidate !== 'string' || !/^[a-f0-9]{64}$/.test(candidate)) throw new ShareError('invalid_candidate');
    return resultAction(user,req,'product',restore,input.expectedIdentity,candidate);
  });
  app.delete('/finds/:findId/suggestions/:resultId/:candidateKey', selected(false));
  app.post('/finds/:findId/suggestions/:resultId/:candidateKey/restore', selected(true));
  app.patch('/finds/:findId/intent', route(async (user, req) => {
    if (!deps.intentEnabled()) throw new ShareError('intent_unavailable', 503);
    const input = body(req, ['intent', 'expectedRevision']);
    if (!Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 0) throw new ShareError('invalid_revision');
    return { revision: await deps.intents.updateIntent(user, findId(req.params.findId), parseIntent(input.intent), Number(input.expectedRevision)) };
  }));
  app.get('/finds/:findId/suggestions', route((user, req) => {
    if (!deps.suggestionsEnabled()) throw new ShareError('suggestions_unavailable', 503);
    return deps.suggestions.detail(user, findId(req.params.findId));
  }));
  app.post('/finds/:findId/suggestions', route((user, req) => {
    if (!deps.suggestionsEnabled()) throw new ShareError('suggestions_unavailable', 503);
    return deps.suggestions.decide(user, findId(req.params.findId), body(req, ['sourceProductId', 'candidateKey', 'action']));
  }));
}
export function registerFindRoutes(app: Express): void {
  const db = createSupabaseAdmin();
  const build = runningFindBuild();
  app.get('/health/find', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ build });
  });
  registerProductImageRoute(app,db);
  registerFindHandlers(app, { shoppingCountry:(req,user)=>resolveShoppingRequestCountry(db,req,user), authenticate: supabaseUserImportAuthenticator(), queries: new FindQueryService(db),
    imports: createUserImportService(db), intents: shareAcceptanceStore(db), suggestions: createShareReviewService(db),
    suggestionsEnabled: () => getEnv('SHARE_SUGGESTIONS_ENABLED') === 'true',
    intentEnabled: () => getEnv('SHARE_INTENT_ENABLED') === 'true',measureAction:(user,req,id,kind,restore)=>recordFindResultAction(db,req,user,id,kind,restore) });
}
