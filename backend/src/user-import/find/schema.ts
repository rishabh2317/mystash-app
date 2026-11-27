import type { SupabaseClient } from '@supabase/supabase-js';

/** Read-only preflight: this release requires the matching, separately approved migration. */
export async function assertFindSchema(db: SupabaseClient): Promise<void> {
  const { data, error } = await db.rpc('product_observation_schema_version').abortSignal(AbortSignal.timeout(5000));
  if (error || data !== 1) throw new Error('Find schema incompatible; matching migration required before this release');
}
