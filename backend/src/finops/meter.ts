import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { createSupabaseAdmin } from '../supabase';

export type Operation = { id: string; kind: 'find' | 'create' | 'presentation' | 'background';
  action: string; userId?: string; parentId?: string; sourceType?: string; sourceId?: string };
export type Units = Record<string, number>;
export type Observation = { units: Units; complete: boolean; model?: string; counters?: Units; status?: number; requestId?: string };
type Event = Record<string, unknown>;
export interface MeterStore {
  link?(id:string,parentId:string): Promise<void>;
  admit(operation: Operation): Promise<void>;
  start(event: Event): Promise<void>;
  finish(id: string, event: Event): Promise<void>;
}
let database: ReturnType<typeof createSupabaseAdmin> | undefined;
async function meterDatabase() {
  if (database) return database;
  const {createSupabaseAdmin} = await import('../supabase');
  return database ??= createSupabaseAdmin((input, init) => fetch(input, {...init,
    signal:AbortSignal.timeout(5000)}));
}

const dbStore: MeterStore = {
  async admit(op) {
    const {error} = await (await meterDatabase()).from('finops_operations').upsert({
      id: op.id, kind: op.kind, action: op.action, user_id: op.userId, parent_id: op.parentId,
      source_type: op.sourceType, source_id: op.sourceId,
    }, {onConflict:'id', ignoreDuplicates:true});
    if (error) throw new Error('FinOps operation unavailable');
  },
  async link(id,parentId) {
    const {error} = await (await meterDatabase()).from('finops_operations').update({parent_id:parentId}).eq('id',id);
    if(error) throw new Error('FinOps attribution unavailable');
  },
  async start(row) {
    const {error} = await (await meterDatabase()).from('finops_events').insert(row);
    if (error) throw new Error('FinOps dispatch unavailable');
  },
  async finish(id, row) {
    const {error} = await (await meterDatabase()).from('finops_events').update(row).eq('id',id);
    if (error) throw new Error('FinOps receipt unavailable');
  },
};
const scope = new AsyncLocalStorage<{operation: Operation; store: MeterStore; retry: number; counters: Units}>();
export const meteringEnabled = () => process.env.FINOPS_METERING_ENABLED === 'true';
export const currentOperation = () => scope.getStore()?.operation;

export async function withOperation<T>(operation: Operation, work: () => Promise<T>, retry = 0,
  store: MeterStore = dbStore): Promise<T> {
  const pilot=process.env.MYSTASH_TOKEN_PILOT_ENABLED==='true' && store===dbStore;
  if (pilot && !meteringEnabled()) throw new Error('Token pilot requires metering');
  if (!meteringEnabled() && store === dbStore) return work();
  await store.admit(operation);
  let trackCreate=false;
  if(pilot && (operation.kind==='create'||operation.kind==='find' && operation.action!=='capture_normalization')){
    const {data,error}=await (await meterDatabase()).from('token_jobs').select('state,mode').eq('id',operation.id).maybeSingle();
    if(error)throw new Error('Token admission unavailable');
    trackCreate=!!data && operation.kind==='create' && operation.action!=='automatic' && (operation.action!=='resolve'||!!operation.parentId);
    if(data?.mode==='enforce' && data.state!=='reserved')throw new Error('token_work_held');
  }
  const counters: Units = {};
  const task=scope.run({operation, store, retry, counters}, () => {
    const cpu = process.cpuUsage();
    return measured('local','operation_run',work,() => {
      const elapsed = process.cpuUsage(cpu);
      return {complete:true,units:{},counters:{...counters,sampled_process_cpu_us:elapsed.user+elapsed.system,
        sampled_rss_bytes:process.memoryUsage.rss()}};
    });
  });
  if(!trackCreate)return task;
  let outcome='failed';
  try{const result=await task;outcome='completed';return result;}
  finally{
    const {error}=await (await meterDatabase()).from('finops_operations').update({outcome,outcome_at:new Date().toISOString()})
      .eq('id',operation.id).is('outcome_at',null);
    if(error)throw new Error('Create outcome unavailable');
  }
}

// IDs, counters and tariff dimensions only. Never pass prompts, provider error text or URLs.
export async function measured<T>(provider: string, stage: string, run: () => Promise<T>,
  observe: (value: T) => Observation | Promise<Observation>, retry = 0, requestedModel?: string): Promise<T> {
  const ctx = scope.getStore();
  if (!ctx) {
    if (!meteringEnabled()) {
      if(process.env.MYSTASH_TOKEN_PILOT_ENABLED==='true')throw new Error('Token pilot requires metering');
      return run();
    }
    return withOperation({id:randomUUID(), kind:'background', action:'unattributed'},
      () => measured(provider,stage,run,observe,retry,requestedModel));
  }
  const id = randomUUID();
  await ctx.store.start({id, operation_id:ctx.operation.id, provider, stage, requested_model:requestedModel,
    queue_retry:ctx.retry, provider_retry:retry, billing_scope:process.env.FINOPS_BILLING_SCOPE || 'default'});
  const started = performance.now();
  let value: T;
  try {
    value = await run();
  } catch (error) {
    await ctx.store.finish(id,{state:'unknown', duration_ms:Math.round(performance.now()-started)});
    throw error;
  }
  const duration = Math.round(performance.now()-started);
  // A lost receipt leaves a durable pending dispatch for reconciliation.
  const result = await observe(value);
  await ctx.store.finish(id,{state:result.complete ? 'observed' : 'unknown', units:result.units,
    counters:result.counters, returned_model:result.model, http_status:result.status,
    vendor_request_id:result.requestId, duration_ms:duration});
  return value;
}

export async function localEvent(stage: string, counters: Units) {
  if (!scope.getStore()) return;
  await measured('local',stage,async () => undefined,() => ({units:{}, counters, complete:true}));
}

export function addResource(name: string, quantity = 1) {
  const ctx = scope.getStore();
  if (ctx) ctx.counters[name] = (ctx.counters[name] ?? 0) + quantity;
}

export async function linkOperation(parentId: string) {
  const ctx = scope.getStore();
  if (ctx && ctx.operation.id !== parentId) await ctx.store.link?.(ctx.operation.id,parentId);
}
