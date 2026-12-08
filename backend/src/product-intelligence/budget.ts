import {AsyncLocalStorage} from 'node:async_hooks';

type RequestCounts = {searches:number; pages:number; started:number};
export const productBudget = new AsyncLocalStorage<RequestCounts & {consumer:boolean}>();
const findBudget = new AsyncLocalStorage<RequestCounts & {products:Map<string,RequestCounts & {consumer:boolean}>}>();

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

export function withProductBudget<T>(id:string,consumer:boolean,work:()=>Promise<T>):Promise<T> {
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
  if(product[kind]>=PRODUCT_BUDGET[kind] || now-product.started>=PRODUCT_BUDGET.deadlineMs) return false;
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
