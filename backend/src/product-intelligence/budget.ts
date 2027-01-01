import {videoVersion} from '../stages/findVideoPolicy';
import {privateImageContext} from '../user-import/media/privacy';
import {addResource} from '../finops/meter';
import {assertImportWorkActive} from '../user-import/workContext';
import {AsyncLocalStorage} from 'node:async_hooks';

type RequestCounts = {searchSkip?: 'request_limit'|'deadline'|'shared_search'|'provider_blocked'; searches:number; pages:number; started:number};
export const productBudget = new AsyncLocalStorage<RequestCounts & {consumer:boolean}>();
const findBudget = new AsyncLocalStorage<RequestCounts & {planned?:Set<string>; active?:Set<RequestCounts>; blocked?:Set<object>;requests?:Map<object,Map<string,Promise<unknown>>>;publicLookups?:number;pending?:Set<string>;products:Map<string,RequestCounts & {consumer:boolean}>}>();

export const FIND_BUDGET = {searches:6,pages:6,deadlineMs:90_000} as const;
export const PRODUCT_BUDGET = {searches:3,pages:3,deadlineMs:45_000} as const;

export function withFindBudget<T>(work:()=>Promise<T>):Promise<T> {
  if(findBudget.getStore()) return work();
  return findBudget.run({searches:0,pages:0,started:Date.now(),products:new Map()},work);
}

/** Continue the same counters and deadline when late visual evidence resolves. */
export function captureFindBudget() {
  const current=findBudget.getStore();
  return <T>(work:()=>Promise<T>)=>current?findBudget.run(current,work):withFindBudget(work);
}

// Register the ordered, eligible Find batch before its first provider call.
// A catalog/cache hit releases its slots for later cards without spending them.
export function planFindProducts(ids:readonly string[]) {
  const scope=findBudget.getStore();
  if(!scope)return;
  scope.pending=new Set(ids);
  if(videoVersion.getStore()==='v2' && !privateImageContext.getStore()){
    const planned=scope.planned??=new Set<string>();
    for(const id of ids)planned.add(id);
  }
}
export function beginFindProduct(id:string) {
  findBudget.getStore()?.pending?.delete(id);
}

export function hasPendingFindProducts() {
  return Boolean(productBudget.getStore()?.consumer && findBudget.getStore()?.pending?.size);
}

export function productPageLimit(){
  return videoConsumer() && findBudget.getStore()?.planned?.size ? 4 : PRODUCT_BUDGET.pages;
}
export function findUsage(id:string){
  const row=findBudget.getStore()?.products.get(id);
  return {searches:row?.searches??0,pages:row?.pages??0,searchSkip:row?.searches?undefined:row?.searchSkip};
}
export function remainingProductRequests(kind:'searches'|'pages') {
  const current=productBudget.getStore();
  if(!current?.consumer) return PRODUCT_BUDGET[kind];
  const scope=findBudget.getStore();
  const cap=(kind==='pages'?productPageLimit():PRODUCT_BUDGET.searches)-current[kind];
  if(!scope)return cap;
  const n=videoConsumer()?scope.planned?.size??0:0;
  // Scale by distinct eligible IDs. Replays and late evidence share this ceiling.
  const limit=Math.max(FIND_BUDGET[kind],kind==='pages'?Math.min(24,3*n):Math.min(16,2*n));
  const available=limit-scope[kind];
  const waiting=n && scope.active ? [...scope.active].filter(r=>r!==current && !r[kind]).length:0;
  const reserve=Math.min((scope.pending?.size??0)+waiting,Math.max(0,available-Number(current[kind]===0)));
  return Math.max(0,Math.min(cap,available-reserve));
}

export function withProductBudget<T>(id:string,consumer:boolean,work:()=>Promise<T>):Promise<T> {
  if(consumer)beginFindProduct(id);
  const budgets=consumer?findBudget.getStore()?.products:undefined;
  const counts=budgets?.get(id)??{searches:0,pages:0,started:Date.now(),consumer};
  budgets?.set(id,counts);
  const scope=findBudget.getStore();
  if(!consumer || !scope?.planned?.has(id))return productBudget.run(counts,work);
  const active=scope.active??=new Set<RequestCounts>();
  active.add(counts);
  return productBudget.run(counts,async()=>{try{return await work();}finally{active.delete(counts);}});
}

export function admitProductRequest(kind:'searches'|'pages'):boolean {
  const product=productBudget.getStore();
  if(!product?.consumer) return true;
  const now=Date.now();
  const find=findBudget.getStore();
  const expired=now-product.started>=PRODUCT_BUDGET.deadlineMs || (find && now-find.started>=FIND_BUDGET.deadlineMs);
  if(expired || remainingProductRequests(kind)===0){
    if(kind==='searches') product.searchSkip=expired?'deadline':'request_limit';
    return false;
  }
  if(find) find[kind]++;
  product[kind]++;
  return true;
}

export function productRequestTimeout(maxMs:number):number {
  const product=productBudget.getStore();
  if(!product?.consumer) return maxMs;
  const now=Date.now();
  const find=findBudget.getStore();
  return Math.max(1,Math.min(maxMs,product.started+PRODUCT_BUDGET.deadlineMs-now,
    find ? find.started+FIND_BUDGET.deadlineMs-now : maxMs));
}

// Optional free lookups never consume slots reserved for merchant verification.
export function admitPublicProductLookup() {
  const scope = findBudget.getStore();
  if (!scope || !productBudget.getStore()?.consumer || productRequestTimeout(1500)<300 ||
      (scope.publicLookups ?? 0)>=2) return false;
  scope.publicLookups=(scope.publicLookups ?? 0)+1;
  return true;
}

// Per Find and provider instance only. Never cache a decision, paid admission
// failure or private upload. Validate each consumer against its own evidence.
export function videoConsumer() {
  return videoVersion.getStore()==='v2' && productBudget.getStore()?.consumer===true && !privateImageContext.getStore();
}
export async function shareMerchantRead<T>(provider:object,kind:'pages'|'searches',key:string,
    load:()=>Promise<T>,reusable:(result:T)=>boolean):Promise<T>{
  const scope=findBudget.getStore();
  if(!scope || !videoConsumer())return load();
  assertImportWorkActive();
  const requests=scope.requests??=new Map();
  let group=requests.get(provider);
  if(!group){group=new Map();requests.set(provider,group);}
  const existing=group.get(key);
  if(existing){
    if(kind==='searches')productBudget.getStore()!.searchSkip='shared_search';
    addResource('find_shared_'+kind);
    const result=await existing as T;
    assertImportWorkActive();
    return structuredClone(result);
  }
  if(group.size>=12)return load();
  const pending=load();
  group.set(key,pending);
  try{
    const value=await pending;
    assertImportWorkActive();
    if(!reusable(value))group.delete(key);
    return structuredClone(value);
  }catch(error){group.delete(key);throw error;}
}

// An auth or rate-limit response should not cost another call for each later card.
// Read the normal cache before checking this per-operation state.
export function skipUnavailableProvider(provider:object, mark=false){
  const scope=findBudget.getStore();
  if(!scope||!videoConsumer())return false;
  if(mark)(scope.blocked??=new Set()).add(provider);
  const unavailable=!!scope.blocked?.has(provider);
  if(unavailable && !mark)productBudget.getStore()!.searchSkip='provider_blocked';
  return unavailable;
}
