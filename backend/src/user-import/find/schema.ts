import {assertTokenRuntime} from '../../tokens/runtime';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Read-only preflight: this release requires the matching, separately approved migration. */
export async function assertFindSchema(db: SupabaseClient): Promise<void> {
  await assertSharedSchema(db);
  await assertVideoSchema(db);
}

export async function assertVideoSchema(db: SupabaseClient): Promise<void> {
  if (['v2','both'].includes(process.env.FIND_VIDEO_VERSION ?? '')) {
    if (process.env.FINOPS_METERING_ENABLED !== 'true') throw Error('Find v2 requires metering');
    const check = await db.rpc('find_video_remaining_micros',{p_op:'00000000-0000-0000-0000-000000000000'})
      .abortSignal(AbortSignal.timeout(5000));
    const column = await db.from('content_source_import_progress').select('video_coverage').limit(0)
      .abortSignal(AbortSignal.timeout(5000));
    if (check.error || column.error) throw Error('Find v2 needs the video coverage migration');
  }
}

export async function assertSharedSchema(db: SupabaseClient): Promise<void> {
  await assertTokenRuntime(db);
  if(process.env.MYSTASH_POOL_ROLE){
    const limits=await db.rpc('fleet_limits_ready').abortSignal(AbortSignal.timeout(5000));
    if(limits.error||limits.data!==true)throw Error('Isolated pools require active fleet provider limits');
  }
  const { data, error } = await db.rpc('product_observation_schema_version').abortSignal(AbortSignal.timeout(5000));
  if (error || data !== 3) throw new Error('Find schema incompatible; matching migration required before this release');
  const release = await db.rpc('first_public_release_ready').abortSignal(AbortSignal.timeout(5000));
  if (release.error || release.data !== true)
    throw new Error('Public release schema incompatible; Stash and Creator migrations required');
  const session = await db.rpc('mystash_session_allowed').abortSignal(AbortSignal.timeout(5000));
  if (session.error || typeof session.data !== 'boolean')
    throw new Error('Account session schema incompatible; matching migration required');
}
