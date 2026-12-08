import { selectFindTarget } from '../share/intentRanking';
import type { FindDetail } from './contract';
import { SupabaseUserImportRepository } from '../SupabaseUserImportRepository';
import { randomUUID } from 'node:crypto';
import { readFindMemberships } from './membershipQuery';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createUserImportBagSync } from '../../content-source/processing/userImportBagSync';
import { SupabasePlaceRepository } from '../../place/SupabasePlaceRepository';
import { syncImportPlaces } from '../../place/syncImportPlaces';
import type { FindMembershipCounts } from './outcome';

export type StashSyncClaim = { id: string; user_id: string; content_source_id: string; stash_sync_revision: number; interest_kind?:string|null; interest_note?:string|null;intent_revision?:number };
export type StashSyncPort = {
  claim(lease: string): Promise<StashSyncClaim[]>;
  targeted?(row:StashSyncClaim,lease:string):Promise<void>;
  products(row: StashSyncClaim): Promise<void>;
  places(row: StashSyncClaim): Promise<void>;
  memberships(row: StashSyncClaim): Promise<Pick<FindMembershipCounts, 'missingProducts' | 'missingPlaces'>>;
  finish(row: StashSyncClaim, lease: string, success: boolean): Promise<boolean>;
};

/** No extraction, search or reasoning calls. Each failed delivery remains durably retryable. */
export async function reconcileStashSync(port: StashSyncPort): Promise<{ complete: number; deferred: number }> {
  const lease = randomUUID();
  const counts = { complete: 0, deferred: 0 };
  for (const row of await port.claim(lease)) {
    let success = false;
    try {
      const targeted=!!port.targeted && !!row.interest_note?.trim();
      if(targeted) await port.targeted!(row,lease);
      const results = targeted ? [] : await Promise.allSettled([port.products(row), port.places(row)]);
      const membership = await port.memberships(row);
      success = results.every(r => r.status === 'fulfilled') && membership.missingProducts === 0 && membership.missingPlaces === 0;
    } catch { /* A storage failure cannot become a false successful delivery. */ }
    try {
      if (await port.finish(row, lease, success) && success) counts.complete++;
      else counts.deferred++;
    } catch { counts.deferred++; } // Lost acknowledgements recover after the claim lease expires.
  }
  return counts;
}

export function createStashSyncPort(db: SupabaseClient): StashSyncPort {
  const products = createUserImportBagSync(db), places = new SupabasePlaceRepository(db);
  return {
    async claim(lease) {
      const { data, error } = await db.rpc('find_claim_stash_sync', { p_lease: lease, p_limit: 25 }).abortSignal(AbortSignal.timeout(25_000));
      if (error) throw new Error('Stash synchronization unavailable');
      return data ?? [];
    },
    async targeted(row:StashSyncClaim,lease:string) {
        const {data,error}=await db.rpc('find_detail',{p_user:row.user_id,p_import:row.id});
        if(error || !data) throw new Error('Find target evidence unavailable');
        const detail=data as FindDetail;
        const target=selectFindTarget(row.interest_kind==='place'?[]:detail.products,
          row.interest_kind==='product'?[]:detail.places,row.interest_note??null);
        const applied=await db.rpc('find_apply_note_target',{p_user:row.user_id,p_import:row.id,
          p_revision:row.intent_revision,p_sync_revision:row.stash_sync_revision,p_lease:lease,p_target:target.closest});
        if(applied.error || applied.data!==true) throw new Error('Find target revised');
    },
    products: row => products.applyIfResolved({ id: row.id, userId: row.user_id, contentSourceId: row.content_source_id }),
    async places(row) {
      const current=await new SupabaseUserImportRepository(db).findById(row.id);
      if(current && current.userId===row.user_id && !current.hiddenAt) await syncImportPlaces(places,current);
    },
    async memberships(row) {
      const counts = (await readFindMemberships(db, row.user_id, [row.id])).get(row.id);
      if (!counts) throw new Error('Import no longer available');
      return counts;
    },
    async finish(row, lease, success) {
      const { data, error } = await db.rpc('find_finish_stash_sync', { p_import: row.id, p_lease: lease,
        p_revision: row.stash_sync_revision, p_success: success }).abortSignal(AbortSignal.timeout(25_000));
      if (error) throw new Error('Stash synchronization acknowledgement unavailable');
      return data === true;
    },
  };
}
