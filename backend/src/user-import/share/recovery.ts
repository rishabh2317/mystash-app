import {reconcileChildren} from '../../tokens/childWork';
import {getProductResolveQueue} from '../../product-intelligence/jobs/productResolveQueue';
import {getIngestQueue} from '../../workers/queue';
import { createStashSyncPort, reconcileStashSync } from '../find/stashSync';
import { createPrivateImageService } from '../media/factory';
import {reconcileFindDelivery} from '../find/terminalDelivery';
import { randomUUID } from 'node:crypto';
import { getEnv } from '../../env';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '../../logger';
import { createContentSourceService } from '../../content-source/factory';
import { createUserImportBagSync } from '../../content-source/processing/userImportBagSync';
import { SupabaseUserImportRepository } from '../SupabaseUserImportRepository';
import { enqueueContentSourceProcessing, getContentSourceProcessingQueue } from '../../content-source/jobs/contentSourceQueue';
import { contentSourceProcessingJobId } from '../../content-source/jobs/jobIdentity';
import { syncImportPlaces } from '../../place/syncImportPlaces';
import { SupabasePlaceRepository } from '../../place/SupabasePlaceRepository';

/** Runs only inside an existing consumer. Atomic bounded claims fence API replicas. */
export async function dispatchAcceptedShares(db: SupabaseClient, imagesOnly=false): Promise<number> {
  const lease = randomUUID();
  const { data, error } = await db.rpc(imagesOnly?'find_claim_image_dispatch':'share_claim_dispatch', { p_lease: lease, p_limit: 25 });
  if (error) throw new Error('share_dispatch_storage_unavailable');
  const imports = new SupabaseUserImportRepository(db), sources = createContentSourceService(db);
  let dispatched = 0;
  for (const row of (data ?? []) as { user_id: string; capture_id: string; import_id: string }[]) {
    try {
      const imported = await imports.findById(row.import_id);
      if (!imported || imported.userId !== row.user_id || imported.hiddenAt || !imported.contentSourceId) continue;
      const source = await sources.getById(imported.contentSourceId);
      if (!source) continue;
      // A late importer must be fanned out after the in-flight owner finishes.
      // Acknowledging this receipt now can miss the owner's final importer snapshot.
      if (source.processingStatus === 'PROCESSING') continue;
      const queue = getContentSourceProcessingQueue();
      // Queue pressure defers durable receipts, never drops them or marks extraction successful.
      if (source.processingStatus === 'RECEIVED' || source.processingStatus === 'QUEUED') {
        const counts = await queue.getJobCounts('wait', 'delayed');
        if ((counts.wait ?? 0) + (counts.delayed ?? 0) >= 1000) continue;
        if (source.processingStatus === 'RECEIVED') {
          const handedOff = await sources.requestProcessing({ contentSource: source, userImportId: imported.id });
          if (handedOff.enqueueFailed) throw new Error('share_dispatch_enqueue_deferred');
        } else {
          const existing = await queue.getJob(contentSourceProcessingJobId(source.id));
          if (!existing || ['failed','completed'].includes(await existing.getState())) {
            await enqueueContentSourceProcessing({ contentSourceId: source.id, userImportId: imported.id });
          }
        }
      } else if (source.processingStatus === 'READY' || source.processingStatus === 'FAILED') {
        if (source.processingStatus==='READY' && process.env.FIND_SCOPED_BRANCHES_ENABLED==='true') {
          const coverage=await sources.requestProcessing({contentSource:source,userImportId:imported.id});
          if(coverage.queued || coverage.enqueueFailed) continue;
        }
        await createUserImportBagSync(db).applyIfResolved(imported);
        await syncImportPlaces(new SupabasePlaceRepository(db), imported);
      }
      if (source.processingStatus === 'RECEIVED' || source.processingStatus === 'QUEUED') {
        const current = await sources.getById(source.id);
        if (current?.processingStatus === 'PROCESSING') continue;
        if (current?.processingStatus === 'READY' || current?.processingStatus === 'FAILED') {
          await createUserImportBagSync(db).applyIfResolved(imported);
          await syncImportPlaces(new SupabasePlaceRepository(db), imported);
        }
      }
      const updated = await db.from('share_acceptance_receipts').update({ dispatch_pending: false, dispatch_lease: null,
        dispatch_after: new Date(Date.now() + 60_000).toISOString() }).eq('user_id', row.user_id)
        .eq('capture_id', row.capture_id).eq('dispatch_lease', lease);
      if (updated.error) throw new Error('share_dispatch_ack_failed');
      dispatched++;
    } catch {
      logger.warn({ event: 'share.dispatch.deferred', captureId: row.capture_id }, 'share.dispatch.deferred');
    }
  }
  return dispatched;
}
export function startShareRecovery(db: SupabaseClient, stopped: () => boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let projecting=false;
  const tick = async () => {
    if (stopped()) return;
    // Previously accepted image receipts must drain independently of URL acceptance gates.
    {
      try { await dispatchAcceptedShares(db,getEnv('SHARE_ACCEPT_ENABLED')!=='true'); } catch { logger.warn({ event: 'share.dispatch.unavailable' }, 'share.dispatch.unavailable'); }
    }
    try { await reconcileStashSync(createStashSyncPort(db)); }
    catch { logger.warn({ event: 'find.stash_sync.deferred' }, 'find.stash_sync.deferred'); }
    try { await createPrivateImageService(db).reconcile(); }
    catch { logger.warn({ event:'find.image_cleanup.deferred' },'find.image_cleanup.deferred'); }
    if(process.env.MYSTASH_TOKEN_PILOT_ENABLED==='true'){
      try {
        const queues=[getContentSourceProcessingQueue(),getProductResolveQueue(),getIngestQueue()];
        await reconcileChildren(Object.fromEntries(queues.map(q=>[q.name,q])));
      } catch { logger.warn({event:'token.children.deferred'},'token.children.deferred'); }
      try {
        const {error}=await db.rpc('token_sweep');
        if(error)throw error;
      } catch { logger.warn({event:'token.reconciliation.deferred'},'token.reconciliation.deferred'); }
      try {
        const {data,error}=await db.rpc('token_check_health');
        if(error)throw error;
        if(data && (data.overdue || data.unattributed || data.walletDrift)){
          logger.warn({event:'token.settlement.alert',...data},'token.settlement.alert');
        }
      } catch { logger.warn({event:'token.health.deferred'},'token.health.deferred'); }
    }
    if(process.env.MYSTASH_SEARCH_OUTBOX==='true'&&!projecting){
      projecting=true;
      void import('../../search/schedule').then(s=>s.drainSearchOutbox(db))
        .catch(()=>logger.warn({event:'search.projection.deferred'},'search.projection.deferred'))
        .finally(()=>{projecting=false;});
    }
    try { await reconcileFindDelivery(db); }
    catch { logger.warn({event:'find.delivery.deferred'},'find.delivery.deferred'); }
    if (!stopped()) { timer = setTimeout(() => void tick(), 30_000); timer.unref(); }
  };
  void tick();
  return () => { if (timer) clearTimeout(timer); };
}
