import { createSupabaseAdmin } from '../supabase';

export async function hiddenCreators(viewer: string | null): Promise<Set<string>> {
  if (!viewer) return new Set();
  const { data, error } = await createSupabaseAdmin().rpc('hidden_creator_ids', { p_viewer: viewer });
  if (error) throw new Error('Could not check profile visibility');
  return new Set(data as string[]);
}
