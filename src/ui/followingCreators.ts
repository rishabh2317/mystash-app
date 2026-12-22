import { isLikelyUserId } from './feedCreatorIdentity';
import type { CreatorViewModel } from '@/src/types/creator';

export type FollowedCreator = Pick<CreatorViewModel, 'userId' | 'username' | 'displayName' | 'avatarUrl' | 'isFollowing'>;
type PublicRow = {
  id: string;
  username: string;
  display_name: string | null;
  profile_photo_url: string | null;
  creator_status: string;
};

export function followingIds(ids: string[], owner: string) {
  return [...new Set(ids.filter(id => id !== owner && isLikelyUserId(id)))];
}

// A batched IN query can return rows in any order. Only the authenticated
// engagement list determines membership and recency.
export function followedCreators(ids: string[], rows: PublicRow[]): FollowedCreator[] {
  const profiles = new Map(rows.map(row => [row.id, row]));
  return ids.flatMap(userId => {
    const row = profiles.get(userId);
    if (!row?.username?.trim() || row.creator_status !== 'ACTIVE') return [];
    return [{
      userId, username: row.username.trim(), displayName: row.display_name?.trim() || null,
      avatarUrl: row.profile_photo_url?.trim() || null, isFollowing: true,
    }];
  });
}
