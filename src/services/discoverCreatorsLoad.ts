import { supabase } from './supabase';
import { fetchPublicCreatorByUsername, UserApiError, BlockedProfileError } from './userApi';
import { discoveryBatch } from './discoveryBatch';
import { boundedMap } from './discoveryWindow';
import { subscribeFeedReload } from './feedRefresh';
import type { EngagementStore } from './engagementStore';
import type { Video } from '../mocks/videos';
import { creatorUsernameFromFeed } from '../ui/feedCreatorIdentity';
import {
  buildDiscoverCreatorSeeds,
  type DiscoverCreatorSuggestion as Suggestion,
} from '../ui/discoverCreators';

type Key = { at: string; id: string };
export type DiscoveryCursor = Key & { legacy?: boolean };
type Page = { items: Suggestion[]; next: DiscoveryCursor | null };
type Options = {
  follows: EngagementStore | null;
  excludeUserId?: string | null;
  excludeUsername?: string | null;
  limit: number;
  signal: AbortSignal;
  detail?: boolean;
  seenHandles?: ReadonlySet<string>;
  cursor?: DiscoveryCursor | null;
  videos?: Video[];
  profile?: typeof fetchPublicCreatorByUsername;
  progress?: (items: Suggestion[]) => void;
};

// Handoff only from the rail that was actually tapped. Never persist viewer data.
let handoff: { store: EngagementStore | null; items: Suggestion[]; at: number } | undefined;
subscribeFeedReload(() => {
  handoff = undefined;
});
export function rememberRail(store: EngagementStore | null, items: Suggestion[]) {
  handoff = { store, items, at: Date.now() };
}
export function warmRail(store: EngagementStore | null) {
  return handoff && handoff.store === store && Date.now() - handoff.at < 15000 ? handoff.items : [];
}

async function fetchVideosWindow(cursor: Key | null | undefined, limit: number, signal: AbortSignal) {
  let query = supabase
    .from('videos')
    .select('id,created_at,curator_id,thumbnail,collection_id')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit);
  if (cursor)
    query = query.or(
      'created_at.lt.' + cursor.at + ',and(created_at.eq.' + cursor.at + ',id.lt.' + cursor.id + ')',
    );
  const { data, error } = await query.abortSignal(signal);
  if (error) throw error;
  const last = data?.at(-1);
  return {
    videos: data ?? [],
    next: last && data?.length === limit ? { at: last.created_at, id: last.id, legacy: true } : null,
  };
}

export async function loadDiscoverCreatorSuggestions(opts: Options): Promise<Page> {
  const { follows, signal, limit, cursor, detail = false } = opts;
  const viewer = follows?.owner;
  const started = follows?.version ?? 0;
  const page = cursor?.legacy
    ? null
    : await discoveryBatch<Page>(
        viewer,
        'creators',
        {
          limit,
          cursor: cursor ?? null,
          exclude: opts.excludeUserId ?? null,
          previews: detail,
        },
        signal,
      );
  if (page) {
    // A coalesced response may have more than one consumer. Keep local
    // follow baselines and feed previews outside the shared payload.
    const items = page.items.map((row) => {
      const item = { ...row };
      const { userId, isFollowing } = item.creator;
      if (typeof isFollowing === 'boolean') follows?.seedMembership(userId, isFollowing, started);
      // If a write finished while the request was in flight, reconcile
      // the count with the membership returned in the same DB snapshot.
      const current = follows?.snapshot(userId);
      item.followerBaseline =
        (current?.delta ?? 0) - Number(current?.active ?? isFollowing) + Number(isFollowing);
      item.followedByLabel = null;
      if (opts.videos && !detail) {
        item.previewUrls = opts.videos
          .filter(
            (video) =>
              video.thumbnail &&
              video.collection_id &&
              creatorUsernameFromFeed(video)?.toLowerCase() === item.creator.username.toLowerCase(),
          )
          .slice(0, 3)
          .map((video) => video.thumbnail);
      }
      return item;
    });
    return { ...page, items };
  }

  // Before rollout use only the lightweight feed projection. Thumbnails are
  // already available there, so no collection request per creator is needed.
  const window = opts.videos
    ? { videos: opts.videos, next: null }
    : await fetchVideosWindow(cursor, detail ? limit : 24, signal);
  const seeds = buildDiscoverCreatorSeeds(window.videos, opts).filter(
    (seed) => !opts.seenHandles?.has(seed.username.toLowerCase()),
  );
  const profiles = new Map(
    (detail ? warmRail(follows) : []).map((row) => [row.creator.username.toLowerCase(), row]),
  );
  let failures = 0;
  const compact = (rows: (Suggestion | null)[]) => rows.filter((x): x is Suggestion => !!x);
  const rows = await boundedMap(
    seeds,
    signal,
    async (seed): Promise<Suggestion | null> => {
      const key = seed.username.toLowerCase();
      const cached = profiles.get(key);
      try {
        const creator =
          cached?.creator ?? (await (opts.profile ?? fetchPublicCreatorByUsername)(seed.username, signal));
        if (creator.userId === viewer || creator.userId === opts.excludeUserId) return null;
        const previewUrls = window.videos
          .filter((v) => v.collection_id && v.thumbnail && creatorUsernameFromFeed(v)?.toLowerCase() === key)
          .slice(0, 3)
          .map((v) => v.thumbnail);
        return {
          creator,
          previewUrls,
          followedByLabel: null,
          followerBaseline: cached?.followerBaseline ?? follows?.confirmedDelta(creator.userId) ?? 0,
        };
      } catch (error) {
        if (
          !(
            error instanceof BlockedProfileError ||
            (error instanceof UserApiError && [301, 403, 404].includes(error.statusCode))
          )
        )
          failures++;
        return null;
      }
    },
    (partial) => opts.progress?.(compact(partial)),
  );
  if (failures && !compact(rows).length) throw Error('Creator profiles unavailable');
  return { items: compact(rows), next: window.next };
}
