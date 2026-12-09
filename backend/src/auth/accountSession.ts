import { createSupabaseUserClient } from '../supabase';

export async function accountSessionUser(client: ReturnType<typeof createSupabaseUserClient>) {
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return null;
  const gate = await client.rpc('mystash_session_allowed').abortSignal(AbortSignal.timeout(5000));
  if (gate.error || gate.data !== true) return null;
  return user;
}
