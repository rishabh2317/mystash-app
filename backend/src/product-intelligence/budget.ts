import {AsyncLocalStorage} from 'node:async_hooks';
export const productBudget = new AsyncLocalStorage<{searches:number;pages:number;started:number;consumer:boolean}>();
export const PRODUCT_BUDGET = {searches:3,pages:3,deadlineMs:45000} as const;
export function admitProductRequest(kind:'searches'|'pages'):boolean {
 const budget=productBudget.getStore();if(!budget || !budget.consumer)return true;
 if(Date.now()-budget.started>=PRODUCT_BUDGET.deadlineMs||budget[kind]>=PRODUCT_BUDGET[kind])return false;
 budget[kind]++;return true;
}

export function productRequestTimeout(maxMs:number):number {const b=productBudget.getStore();return b?.consumer?Math.max(1,Math.min(maxMs,PRODUCT_BUDGET.deadlineMs-(Date.now()-b.started))):maxMs;}
