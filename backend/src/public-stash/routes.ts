import {withMerchantBadges} from './merchantBadges';
import {PAGE_SIZE, validators, packWindow} from './window';
import {getEnv} from '../env';
import {meteringEnabled,withOperation,type MeterStore} from '../finops/meter';
import {GooglePlacePhotoProvider} from '../place/photos/GooglePlacePhotoProvider';
import {hiddenCreators} from '../user/profileVisibility';
import {logger} from '../logger';
import {attributionLink} from '../place/photos/contract';
import {getBullmqCommandRedis} from '../workers/redisConnection';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Express,Request,Response} from 'express';
import {createHash,randomUUID} from 'node:crypto';
import {requireAuthUserId,optionalVerifiedUserId} from '../auth/requireAuth';
import {createSupabaseAdmin} from '../supabase';
import {createProductPageService} from '../product-page/factory';
import {resolveShoppingRequestCountry} from '../shopping/requestCountry';
import {createProductRedirectHandler} from '../shopping/productRedirect';
import {StoredVenuePhoto, venuePhotoIdentity} from '../place/photos/StoredVenuePhoto';
import {SupabasePlaceRepository} from '../place/SupabasePlaceRepository';
import {analyticsEnabled} from '../analytics/flags';
import {PublicStashService} from './service';
import {StashError,uuid,version,itemInput,type StashSettings} from './contracts';
import {crawler,recordStashAction} from './measurement';
export const publicStashEnabled=()=>process.env.PUBLIC_STASH_ENABLED==='true';
const buckets=new Map<string,{since:number;count:number}>();
async function rateKey(raw:string,max:number){
 const key=createHash('sha256').update(raw).digest('hex'),now=performance.now();
 if(process.env.REDIS_URL){try{const redis=getBullmqCommandRedis();if(redis.status==='ready'){
  const count=Number(await redis.eval("local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('PEXPIRE',KEYS[1],60000) end;return n",1,`public-stash:rate:${key}`));return count<=max;
 }}catch{/* Keep the bounded local guard available if shared Redis is unavailable. */}}
 // Fixed windows are inserted in start order. Updating an existing Map
 // entry preserves that order, so eviction only needs the expired prefix.
 for (const [oldKey, bucket] of buckets) {
   if (now - bucket.since < 60_000) break;
   buckets.delete(oldKey);
 }
 const b=buckets.get(key)??{since:now,count:0};if((!buckets.has(key)&&buckets.size>=5000)||b.count>=max)return false;b.count++;buckets.set(key,b);return true;
}
export async function publicStashRateAllowed(req:Request,max=120){
 const lane=req.method==='GET'||req.method==='HEAD'?'read':'write';
 return rateKey(`ip:${lane}:${req.ip??req.socket.remoteAddress}`,max);
}

function fail(res:Response,error:unknown){const status=error instanceof StashError?error.status:503;res.status(status).json({error:status===409?'Refresh publication state and try again.':status===400?'Invalid Public Stash request.':'Stash unavailable'});}
export function registerPublicStashRoutes(app:Express,deps:{db?:SupabaseClient;authenticate?:typeof requireAuthUserId;hidden?:typeof hiddenCreators;meter?:MeterStore}={}){
 const db=deps.db??createSupabaseAdmin(),svc=new PublicStashService(db),products=createProductPageService(db);
 let redirect:ReturnType<typeof createProductRedirectHandler>|null=null;
 const googlePhotos=new GooglePlacePhotoProvider({apiKey:getEnv('GOOGLE_PLACES_API_KEY')});
 const photos=new StoredVenuePhoto(db), placeRepo=new SupabasePlaceRepository(db);
 // A preview must pass verified-email authentication. Reuse that result
 // only within this request, keeping both viewer blocks and owner rate checks.
 const verifiedPreview=new WeakMap<Request,string>();
 const wrap=(fn:(req:Request,res:Response)=>Promise<unknown>)=>async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  if(!publicStashEnabled()){res.status(404).json({error:'Stash unavailable'});return;}
  if(!await publicStashRateAllowed(req)){res.status(429).json({error:'Please try again shortly'});return;}
  const started=Date.now();try{
    if(req.params.publicId && req.headers.authorization){
      const isPreview=req.query.preview==='1';
      const actor=await (deps.authenticate??requireAuthUserId)(req,res,{requireVerifiedEmail:isPreview});
      if(actor && isPreview) verifiedPreview.set(req,actor);
      if(!actor)return;
      const hidden=await (deps.hidden??hiddenCreators)(actor);
      if(hidden.size){
        const {data,error}=await db.from('public_stashes').select('user_id').eq('public_id',uuid(req.params.publicId)).maybeSingle();
        if(error)throw error;
        if(data && hidden.has(data.user_id))throw new StashError(404,'Stash unavailable');
      }
    }
    await fn(req,res);
  }catch(e){fail(res,e);}finally{logger.info({route:req.route?.path,status:res.statusCode,durationMs:Date.now()-started},'public_stash.request');}
 };
 const owner=async(req:Request,res:Response,max=120)=>{const actor=verifiedPreview.get(req)??await (deps.authenticate??requireAuthUserId)(req,res,{requireVerifiedEmail:true});if(actor&&!await rateKey(`actor:${req.method}:${actor}`,max)){res.status(429).json({error:'Please try again shortly'});return null;}return actor;};
 async function preview(req:Request,res:Response){if(req.query.preview!=='1')return null;return await owner(req,res);}
 app.get('/public-stashes/me',wrap(async(req,res)=>{const user=await owner(req,res);if(user)res.json(req.query.header==='1'?await svc.rpc<StashSettings>('stash_owner_header',{p_user:user}):await svc.settings(user));}));
 app.put('/public-stashes/me/visibility',wrap(async(req,res)=>{
  const user=await owner(req,res,30);if(!user)return;
  if(!['private','public'].includes(req.body?.visibility)||Object.keys(req.body).some(k=>!['visibility','expectedVersion'].includes(k)))throw new StashError(400,'Invalid request');
  res.json(await svc.rpc<StashSettings>('public_stash_visibility',{p_user:user,p_visibility:req.body.visibility,p_version:version(req.body.expectedVersion)}));
 }));
 for(const [path,kind] of [['products','product'],['places','place']] as const)app.put(`/public-stashes/me/${path}/:membershipId/publication`,wrap(async(req,res)=>{
  const user=await owner(req,res,30);if(!user)return;
  if(typeof req.body?.published!=='boolean'||(req.body.enablePublic!==undefined&&typeof req.body.enablePublic!=='boolean')||Object.keys(req.body).some(k=>!['published','expectedVersion','enablePublic'].includes(k)))throw new StashError(400,'Invalid request');
  res.json(await svc.rpc('public_stash_publish',{p_user:user,p_kind:kind,p_membership:uuid(req.params.membershipId),p_published:req.body.published,p_version:version(req.body.expectedVersion),p_enable:req.body.enablePublic===true}));
 }));
 app.get('/public-stashes/me/insights',wrap(async(req,res)=>{const user=await owner(req,res);if(!user)return;const days=Number(req.query.days??7);if(![7,30].includes(days))throw new StashError(400,'Invalid range');res.json({...await svc.rpc<object>('public_stash_insights',{p_user:user,p_days:days}),enabled:analyticsEnabled()});}));
 app.get('/public-stashes/:publicId',wrap(async(req,res)=>{
  const viewer=await preview(req,res);
  if(req.query.preview==='1'&&!viewer)return;
  const id=uuid(req.params.publicId);
  if(req.query.window!=='1') return void res.json(await svc.page(id,req.query,viewer));
  const tags=validators(req.query.known);
  const page=await svc.window(id,req.query,viewer,Math.max(1,tags.length)*PAGE_SIZE);
  if(page.tab==='products' && req.query.providers==='1' && page.items.length && !crawler(req)){
    try {
      const country=await resolveShoppingRequestCountry(db,req,viewer??undefined);
      page.items=await withMerchantBadges(db,page.items,country);
    } catch {
      logger.warn({route:req.route?.path},'public_stash.badges_unavailable');
    }
  }
  if(page.tab==='places' && req.query.photos==='1' && !crawler(req)){
    try {
      const images=await photos.readPage(page.items.map(item=>item.id));
      page.items=page.items.map(item=>({...item,photo:images.get(item.id)??null}));
    } catch {
      // Omission preserves the existing on-demand photo path on lookup failure.
      logger.warn({route:req.route?.path},'public_stash.photo_batch_unavailable');
    }
  }
  res.json(packWindow(page,tags));
 }));
 app.get('/public-stashes/:publicId/products/:namespace/:productId/page',wrap(async(req,res)=>{
  const publicId=uuid(req.params.publicId),id=uuid(req.params.productId),viewer=await preview(req,res);if(req.query.preview==='1'&&!viewer)return;
  await svc.item(publicId,'product',req.params.namespace,id,viewer);
  const commerceCountry=await resolveShoppingRequestCountry(db,req);
  if(req.query.projection==='offers') return void res.json(await products.getPublicShopOptions(id,commerceCountry));
  const page=await products.getPage(id,{country:commerceCountry,publicRead:true});
  const actor=viewer??await optionalVerifiedUserId(req);let viewerSaved=false;
  if(actor){const saved=await db.from('cart_items').select('id').eq('user_id',actor).is('removed_at',null).or(`catalog_product_id.eq.${page.productId},discovered_product_id.eq.${page.productId}`).limit(1);viewerSaved=!saved.error&&!!saved.data?.length;}
  res.json({...page,viewerSaved,commerceCountry});
 }));
 app.get('/public-stashes/:publicId/places/:placeId',wrap(async(req,res)=>{
  const viewer=await preview(req,res);if(req.query.preview==='1'&&!viewer)return;
  const place=await svc.item(uuid(req.params.publicId),'place','place',uuid(req.params.placeId),viewer);
  const actor=viewer??await optionalVerifiedUserId(req);let viewerSaved=false;if(actor){const saved=await db.from('user_place_saves').select('id').eq('user_id',actor).eq('place_id',place.id).is('removed_at',null).limit(1);viewerSaved=!saved.error&&!!saved.data?.length;}
  res.json({viewerSaved,id:place.id,name:place.name,category:place.category,city:place.city,region:place.region,country:place.country,locality:place.locality,formattedAddress:place.formattedAddress,latitude:place.latitude,longitude:place.longitude,mapsUrl:attributionLink(place.mapsUrl),provider:place.provider});
 }));
 app.get('/public-stashes/:publicId/places/:placeId/photo',wrap(async(req,res)=>{
  const viewer=await preview(req,res);if(req.query.preview==='1'&&!viewer)return;
  const width=Number(req.query.width??640);if(![128,256,640].includes(width))throw new StashError(400,'Invalid size');
  const place=await svc.item(uuid(req.params.publicId),'place','place',uuid(req.params.placeId),viewer);
  if(crawler(req)){res.json({image:null});return;}
  if(req.query.publicImages!=='1'){res.json({image:null});return;}
  const canonical=await placeRepo.findPlaceById(place.id);
  const image=canonical && await photos.read(place.id, venuePhotoIdentity(canonical));
  res.json({image});

 }));
 app.post('/public-stashes/:publicId/places/:placeId/photo/google',wrap(async(req,res)=>{
  const viewer=await preview(req,res);
  if(req.query.preview==='1'&&!viewer)return;
  const place=await svc.item(uuid(req.params.publicId),'place','place',uuid(req.params.placeId),viewer);
  if(crawler(req)||place.provider!=='google'||!meteringEnabled()){res.json({image:null});return;}
  const clientHash=createHash('sha256').update(req.ip??req.socket.remoteAddress??'unknown').digest('hex');
  const admission=await db.rpc('public_photo_admit',{p_client_hash:clientHash}).abortSignal(AbortSignal.timeout(2500));
  if(admission.error)throw admission.error;
  if(admission.data!==true){
    res.status(429).json({error:'Please try again shortly'});return;
  }
  const image=await withOperation({id:randomUUID(),kind:'presentation',action:'public_place_photo'},
    ()=>googlePhotos.photo(place.providerPlaceId,640),0,deps.meter);
  res.json({image});
 }));
 app.post('/public-stashes/:publicId/items/save',wrap(async(req,res)=>{
  const user=await owner(req,res,60);if(!user)return;const item=itemInput(req.body),stash=uuid(req.params.publicId);
  if(Object.keys(req.body).some(k=>!['kind','namespace','itemId'].includes(k)))throw new StashError(400,'Invalid save');
  const result=await svc.rpc<{saved:boolean;created:boolean}>('public_stash_save',{p_user:user,p_public:stash,p_kind:item.kind,p_namespace:item.namespace,p_item:item.itemId});
  if(result.created)await recordStashAction(db,req,user,stash,'stash.item_saved',item.kind,item.itemId,item.namespace==='place'?undefined:item.namespace);
  res.json(result);
 }));
 app.get('/public-stashes/:publicId/products/:namespace/:productId/outbound',wrap(async(req,res)=>{
  const stash=uuid(req.params.publicId),id=uuid(req.params.productId);await svc.item(stash,'product',req.params.namespace,id);
  if(req.query.discovery==='1'){
   const page=await products.getPage(id,{country:await resolveShoppingRequestCountry(db,req),publicRead:true});if(!page.discovery)throw new StashError(404,'Unavailable');
   const user=await optionalVerifiedUserId(req);
   await recordStashAction(db,req,user,stash,'merchant.outbound_resolved','product',id,req.params.namespace==='catalog'?'catalog':'discovered',{destination_kind:page.discovery.kind,affiliate:false,request_id:/^[0-9a-f-]{36}$/i.test(String(req.headers['x-mystash-outbound-id']??req.query.eventId))?String(req.headers['x-mystash-outbound-id']??req.query.eventId):randomUUID()});
   if(req.query.format==='json')res.json({url:page.discovery.url,merchantName:null,country:page.discovery.country});else res.redirect(302,page.discovery.url);return;
  }
  delete req.query.collectionId;delete req.query.tagId;delete req.query.creatorId;delete req.query.videoId;
  req.params.id=id;req.query.publicStashId=stash;redirect??=createProductRedirectHandler(db);await redirect(req,res);
 }));
}
