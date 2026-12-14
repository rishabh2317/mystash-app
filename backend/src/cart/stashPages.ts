import type { Express, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CartService, CartServiceError } from './CartService';
import { mapRow } from './SupabaseCartRepository';
import type { CartItemView } from './domain/types';
import { resolvePersistableCategory } from '../product-intelligence/domain/categoryTaxonomy';
import { FindQueryService } from '../user-import/find/queryService';
import { resolveShoppingRequestCountry } from '../shopping/requestCountry';
import { sendCartRouteError } from './routes';

import { registerPrivateStashSearch, type ProductKey as Key } from './stashSearch';
type Facet = {origin:'catalog'|'discovered'|'finding';raw:string;total:number};
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const pageSize = 24;

function cursor(value: unknown): Key | null {
  if (value === undefined) return null;
  if (typeof value === 'string' && value.length < 256) {
    try {
      const key = JSON.parse(value) as Key;
      if (uuid.test(key.id) && (key.kind === 'cart' || key.kind === 'finding') &&
        typeof key.stamp === 'string' && /^\d{4}-\d\d-\d\dT/.test(key.stamp) && Number.isFinite(Date.parse(key.stamp))) return key;
    } catch { /* invalid cursor */ }
  }
  throw new CartServiceError('Invalid Stash cursor',400);
}

function category(f: Facet) {
  const raw = f.raw.trim();
  const mapped = f.origin === 'finding' ? raw : resolvePersistableCategory(raw) ?? (f.origin === 'catalog' ? raw : '');
  return !mapped || /^(?:unknown|n\/?a)$/i.test(mapped) ? 'Other' : mapped;
}

export function registerStashPageRoutes(app:Express, db:SupabaseClient, cart:CartService,
  owner:(req:Request,res:Response)=>Promise<string|null>, markSimilar:(user:string,items:CartItemView[])=>Promise<void>) {
  const finds = new FindQueryService(db);
  async function facetsFor(user:string):Promise<Facet[]> {
    const {data,error}=await db.rpc('stash_product_facets',{p_user:user});
    if(error) throw error;
    return data;
  }
  async function categories(user:string,filter:string) {
    const raw:Record<string,string[]> = {catalog:[],discovered:[],finding:[]};
    for (const f of await facetsFor(user)) if(category(f)===filter) raw[f.origin].push(f.raw);
    return raw;
  }
  async function products(req:Request,user:string,keys:Key[]) {
    const ids = keys.filter(k=>k.kind==='cart').map(k=>k.id);
    let publications: import('../public-stash/contracts').Publication[]=[];
    const readCart = async () => {
      if (!ids.length) return [];
      const rows = await db.from('cart_items').select('*').eq('user_id',user).is('removed_at',null).in('id',ids);
      if (rows.error) throw rows.error;
      publications=rows.data.map(r=>({membershipId:r.id,itemId:r.catalog_product_id??r.discovered_product_id,
        namespace:r.catalog_product_id?'catalog':'discovered',published:!!r.published_at,version:r.publication_version}));
      const {items} = await cart.projectRows(user,rows.data.map(mapRow));
      await markSimilar(user,items);
      return items;
    };
    const [items,findings] = await Promise.all([readCart(),finds.privateFindingPage(user,
      keys.filter(k=>k.kind==='finding').map(k=>k.id),()=>resolveShoppingRequestCountry(db,req))]);
    return {items,findings,keys,publications};
  }
  registerPrivateStashSearch(app,db,{owner,categories,products});
  app.get('/cart/categories',async(req,res)=>{
    try {
      const user=await owner(req,res);
      if(!user) return;
      const facets=await facetsFor(user);
      const categories=[...new Set(facets.map(category))].sort((a,b)=>a==='Other'?1:b==='Other'?-1:a.localeCompare(b));
      res.json({categories});
    } catch(e){sendCartRouteError(res,e,'categories');}
  });
  app.get('/cart/page', async (req,res) => {
    try {
      const user = await owner(req,res);
      if (!user) return;
      const before = cursor(req.query.cursor);
      const filter = req.query.category;
      if (filter !== undefined && (typeof filter !== 'string' || !filter)) throw new CartServiceError('Invalid category',400);
      const raw = filter ? await categories(user,filter) : null;
      const {data,error} = await db.rpc('stash_product_window',{p_user:user,p_before:before?.stamp??null,
        p_id:before?.id??null,p_kind:before?.kind??null,p_limit:pageSize+1,p_categories:raw});
      if (error) throw error;
      const keys = (data as Key[]).slice(0,pageSize);
      res.json({...await products(req,user,keys),cursor:data.length>pageSize?JSON.stringify(keys[keys.length-1]):null});
    } catch(e) { sendCartRouteError(res,e,'page'); }
  });
  app.get('/cart/count',async(req,res)=>{
    try {
      const user = await owner(req,res);
      if (!user) return;
      const {count,error} = await db.from('cart_items').select('id',{head:true,count:'exact'})
        .eq('user_id',user).is('removed_at',null);
      if (error) throw error;
      res.json({itemCount:count});
    } catch(e) {sendCartRouteError(res,e,'count');}
  });
  app.post('/cart/lines',async(req,res)=>{
    try {
      const user = await owner(req,res);
      if(!user) return;
      const ids = req.body?.ids;
      if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string'||!uuid.test(id)))
        throw new CartServiceError('Invalid product IDs',400);
      if (!ids.length) {res.json(req.body.membershipOnly===true?{ids:[]}:{items:[]});return;}
      if(req.body.membershipOnly===true) {
        const canonical=await db.rpc('stash_catalog_membership_ids',{p_user:user,p_ids:ids});
        if(canonical.error) throw canonical.error;
        res.json({ids:canonical.data});
        return;
      }
      const rows=await db.rpc('stash_cart_for_products',{p_user:user,p_ids:ids});
      if(rows.error) throw rows.error;
      const {items}=await cart.projectRows(user,rows.data.map(mapRow));
      await markSimilar(user,items);
      res.json({items});
    } catch(e) {sendCartRouteError(res,e,'memberships');}
  });
}
