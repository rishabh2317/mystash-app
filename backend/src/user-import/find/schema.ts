import {assertTokenRuntime} from '../../tokens/runtime';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Read-only preflight: this release requires the matching, separately approved migration. */
export async function assertFindSchema(db: SupabaseClient): Promise<void> {
  await assertTokenRuntime(db);
  const { data, error } = await db.rpc('product_observation_schema_version').abortSignal(AbortSignal.timeout(5000));
  if (error || data !== 3) throw new Error('Find schema incompatible; matching migration required before this release');
}
