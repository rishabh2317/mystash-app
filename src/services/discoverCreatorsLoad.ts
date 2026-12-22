import { fetchVideos } from '@/src/services/supabase';
import { listCreatorCollections } from '@/src/services/collectionApi';
import { fetchPublicCreatorByUsername } from '@/src/services/userApi';
import {
  buildDiscoverCreatorSeeds,
  DISCOVER_CREATORS_PAGE_LIMIT,
  type DiscoverCreatorSuggestion,
} from '@/src/ui/discoverCreators';

/**
 * Loads Discover Creators suggestions from the Home feed creator stream
 * (same source as Search discovery). Hydrates public profiles
 * and up to 3 collection thumbnails. Never invents mutuals.
 */
export async function loadDiscoverCreatorSuggestions(opts: {
  excludeUserId?: string | null;
  excludeUsername?: string | null;
  limit?: number;
  followerDelta?: (id: string) => number;
}): Promise<DiscoverCreatorSuggestion[]> {
  const limit = Math.min(
    Math.max(1, opts.limit ?? DISCOVER_CREATORS_PAGE_LIMIT),
    DISCOVER_CREATORS_PAGE_LIMIT,
  );

  let videos;
  try {
    videos = await fetchVideos();
  } catch {
    return [];
  }

  const seeds = buildDiscoverCreatorSeeds(videos, {
    excludeUserId: opts.excludeUserId,
    excludeUsername: opts.excludeUsername,
    limit,
  });

  const out: DiscoverCreatorSuggestion[] = [];
  for (const seed of seeds) {
    try {
      const profile = await fetchPublicCreatorByUsername(seed.username);
      if (opts.excludeUserId && profile.userId === opts.excludeUserId) continue;

      const followerBaseline = opts.followerDelta?.(profile.userId) ?? 0;
      let previewUrls: string[] = [];
      try {
        const page = await listCreatorCollections(profile.userId, { limit: 3 });
        previewUrls = page.collections
          .map((c) => c.heroThumbnailUrl?.trim() || null)
          .filter((u): u is string => Boolean(u))
          .slice(0, 3);
      } catch {
        previewUrls = [];
      }

      out.push({
        creator: profile,
        followerBaseline,
        previewUrls,
        followedByLabel: null,
      });
    } catch {
      /* skip unavailable creators */
    }
  }
  return out;
}
