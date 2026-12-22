import { followingPage } from './engagementApi';
import { supabase } from './supabase';
import { followedCreators, followingIds } from '../ui/followingCreators';

export async function loadFollowing(owner: string, signal: AbortSignal, cursor?: string) {
  // Older servers return up to 100 IDs and no cursor. Both shapes fit one public lookup.
  const page = await followingPage(owner, cursor, signal);
  const ids = followingIds(page.ids, owner);
  if (!ids.length) return { creators: [], next: page.next };
  const {data, error} = await supabase.from('user_public_profiles')
    .select('id,username,display_name,profile_photo_url,creator_status')
    .eq('creator_status', 'ACTIVE').in('id', ids).abortSignal(signal);
  if (error) throw error;
  return { creators: followedCreators(ids, data), next: page.next };
}
