import {AsyncLocalStorage} from 'node:async_hooks';

type RequestCounts = {searches:number; pages:number; started:number};
export const productBudget = new AsyncLocalStorage<RequestCounts & {consumer:boolean}>();
const findBudget = new AsyncLocalStorage<RequestCounts & {publicLookups?:number;pending?:Set<string>;products:Map<string,RequestCounts & {consumer:boolean}>}>();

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
  if(scope) scope.pending=new Set(ids);
}
export function beginFindProduct(id:string) {
  findBudget.getStore()?.pending?.delete(id);
}

export function hasPendingFindProducts() {
  return Boolean(productBudget.getStore()?.consumer && findBudget.getStore()?.pending?.size);
}

export function remainingProductRequests(kind:'searches'|'pages') {
  const current=productBudget.getStore();
  if(!current?.consumer) return PRODUCT_BUDGET[kind];
  const scope=findBudget.getStore();
  const cap=PRODUCT_BUDGET[kind]-current[kind];
  if(!scope)return cap;
  const available=FIND_BUDGET[kind]-scope[kind];
  const reserve=Math.min(scope.pending?.size??0,Math.max(0,available-Number(current[kind]===0)));
  return Math.max(0,Math.min(cap,available-reserve));
}

export function withProductBudget<T>(id:string,consumer:boolean,work:()=>Promise<T>):Promise<T> {
  if(consumer)beginFindProduct(id);
  const budgets=consumer?findBudget.getStore()?.products:undefined;
  const counts=budgets?.get(id)??{searches:0,pages:0,started:Date.now(),consumer};
  budgets?.set(id,counts);
  return productBudget.run(counts,work);
}

export function admitProductRequest(kind:'searches'|'pages'):boolean {
  const product=productBudget.getStore();
  if(!product?.consumer) return true;
  const now=Date.now();
  const find=findBudget.getStore();
  if(remainingProductRequests(kind)===0 || now-product.started>=PRODUCT_BUDGET.deadlineMs) return false;
  if(find && (find[kind]>=FIND_BUDGET[kind] || now-find.started>=FIND_BUDGET.deadlineMs)) return false;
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
