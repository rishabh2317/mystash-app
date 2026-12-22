import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { useAuth } from '@/contexts/AuthContext';
import {
  mapAggregateToFeedCollectionContext,
  type FeedCollectionCounters, type FeedCollectionContext,
} from '@/src/mappers/feedCollectionContext';
import type { Video } from '@/src/mocks/videos';
import { fetchCollectionById, listCreatorCollections } from '@/src/services/collectionApi';
import { useCollectionEngagement } from '@/src/services/collectionEngagement';
import { useCollectionSaveHandler } from '@/src/services/collectionSaveOrchestration';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import { shareCollection } from '@/src/services/shareLinks';
import { useReelLikeEngagement } from '@/src/services/reelLikeEngagement';
import {
  creatorDisplayNameFromFeed,
  creatorUsernameFromFeed,
  shouldShowFeedFollow,
} from '@/src/ui/feedCreatorIdentity';
import { creatorMoreReelTarget, type CreatorMoreReelTarget } from '@/src/ui/collectionCreatorMore';

type FeedContext = FeedCollectionContext & {baseline: number; account?: string};
const creatorCollectionsCache = new Map<string, { at: number; page: Awaited<ReturnType<typeof listCreatorCollections>> }>();
const CREATOR_COLLECTIONS_TTL_MS = 60_000;

function bumpCounter(
  counters: FeedCollectionCounters,
  key: keyof FeedCollectionCounters,
  delta: number,
): FeedCollectionCounters {
  return { ...counters, [key]: Math.max(0, counters[key] + delta) };
}

/**
 * Lazy per-active-reel Collection identity for Home / Search Reel.
 * Does not prefetch the whole feed. Follow stays hidden until creator UUID resolves.
 */
export function useFeedReelEngagement(
  video: Video | undefined,
  opts?: { surface?: string },
) {
  const engagementSurface = opts?.surface ?? 'home_reel';
  const { user } = useAuth();
  const reelLike = useReelLikeEngagement(video, engagementSurface);
  const collectionId = video?.collection_id?.trim() || '';
  const [context, setContext] = useState<FeedContext | null>(null);
  const {saves} = useCollectionEngagement();
  const {contextCache, account} = useMemo(() => ({
    contextCache: new Map<string, FeedContext>(), account:saves?.owner,
  }), [saves]);
  const [moreFromCreator, setMoreFromCreator] = useState<CreatorMoreReelTarget | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    if (!collectionId) {
      setContext(null);
      return;
    }
    const cached = contextCache.get(collectionId);
    if (cached) {
      setContext(cached);
      return;
    }
    setContext(null);
    let cancelled = false;
    void fetchCollectionById(collectionId)
      .then((aggregate) => {
        const next = {...mapAggregateToFeedCollectionContext(aggregate), account, baseline: saves?.confirmedDelta(collectionId) ?? 0};
        if (contextCache.size >= 100) contextCache.delete(contextCache.keys().next().value!);
        contextCache.set(collectionId, next);
        if (!cancelled && requestId.current === id) setContext(next);
      })
      .catch(() => {
        if (!cancelled && requestId.current === id) setContext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId, contextCache, saves, account]);

  const currentContext = context?.collectionId === collectionId && context.account === account ? context : null;

  const creatorId = currentContext?.creator.id?.trim() || '';

  useEffect(() => {
    if (!creatorId || !collectionId) {
      setMoreFromCreator(null);
      return;
    }
    const cached = creatorCollectionsCache.get(creatorId);
    if (cached && Date.now() - cached.at < CREATOR_COLLECTIONS_TTL_MS) {
      setMoreFromCreator(creatorMoreReelTarget(cached.page.collections, collectionId, cached.page.nextCursor));
      return;
    }
    let cancelled = false;
    void listCreatorCollections(creatorId, { limit: 4 })
      .then((page) => {
        if (creatorCollectionsCache.size >= 100) {
          const oldest = creatorCollectionsCache.keys().next().value;
          if (oldest) creatorCollectionsCache.delete(oldest);
        }
        creatorCollectionsCache.set(creatorId, { at: Date.now(), page });
        if (cancelled) return;
        setMoreFromCreator(creatorMoreReelTarget(page.collections, collectionId, page.nextCursor));
      })
      .catch(() => {
        if (!cancelled) setMoreFromCreator(null);
      });
    return () => {
      cancelled = true;
    };
  }, [creatorId, collectionId]);

  const username =
    currentContext?.creator.username ?? (video ? creatorUsernameFromFeed(video) : null);
  const displayName =
    currentContext?.creator.displayName ?? (video ? creatorDisplayNameFromFeed(video) : 'Creator');
  const avatarUrl = currentContext?.creator.avatarUrl ?? null;
  const isSelf = Boolean(user && creatorId && user.id === creatorId);

  const counters = currentContext?.counters ?? { views: 0, saves: 0, shares: 0 };

  const patchCounters = useCallback(
    (patch: (prev: FeedCollectionCounters) => FeedCollectionCounters) => {
      setContext((prev) => {
        if (!prev || prev.collectionId !== collectionId) return prev;
        const next = { ...prev, counters: patch(prev.counters) };
        contextCache.set(prev.collectionId, next);
        return next;
      });
    },
    [collectionId, contextCache],
  );

  const {isSaved, savePending, onSavePress, saveDelta} = useCollectionSaveHandler({
    collectionId,
    creatorId: creatorId || null,
  });

  const {isFollowing, followPending, onFollowPress} = useCreatorFollowHandler({
    creatorId,
    username: username ?? '',
    isSelf,
  });

  const onSharePress = useCallback(async () => {
    if (!collectionId) return;
    try {
      const shared = await shareCollection({
        collectionId,
        title: currentContext?.title ?? video?.video_title ?? video?.product_name ?? null,
        creatorId: creatorId || null,
        surface: engagementSurface,
      });
      if (shared) {
        patchCounters((c) => bumpCounter(c, 'shares', 1));
      }
    } catch (e) {
      Alert.alert('Share', e instanceof Error ? e.message : 'Could not share collection.');
    }
  }, [
    collectionId,
    currentContext?.title,
    creatorId,
    engagementSurface,
    patchCounters,
    video?.product_name,
    video?.video_title,
  ]);

  return {
    collectionId,
    username,
    displayName,
    avatarUrl,
    isSelf,
    showFollow: shouldShowFeedFollow({ creatorId, isSelf }),
    isFollowing,
    followPending,
    onFollowPress,
    showLike: Boolean(reelLike.reelId),
    isLiked: reelLike.liked,
    likeCount: reelLike.likeCount,
    likePending: reelLike.likePending,
    onLikePress: reelLike.onLikePress,
    canSaveShare: Boolean(collectionId),
    isSaved,
    savePending,
    onSavePress,
    onSharePress,
    savesCount: Math.max(0, counters.saves + saveDelta - (currentContext?.baseline ?? 0)),
    sharesCount: counters.shares,
    viewsCount: counters.views,
    moreFromCreator,
  };
}
