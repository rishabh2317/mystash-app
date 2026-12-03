import { useCallback, useEffect, useRef, useState } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { useAuth } from '@/contexts/AuthContext';
import {
  mapAggregateToFeedCollectionContext,
  type FeedCollectionCounters,
} from '@/src/mappers/feedCollectionContext';
import type { FeedCollectionContext } from '@/src/mappers/feedCollectionContext';
import type { Video } from '@/src/mocks/videos';
import { fetchCollectionById, listCreatorCollections } from '@/src/services/collectionApi';
import { useCollectionSaveHandler } from '@/src/services/collectionSaveOrchestration';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import { isCollectionSaved, isFollowingCreator } from '@/src/services/engagementApi';
import { shareCollection } from '@/src/services/shareLinks';
import { useReelLikeEngagement } from '@/src/services/reelLikeEngagement';
import {
  creatorDisplayNameFromFeed,
  creatorUsernameFromFeed,
  shouldShowFeedFollow,
} from '@/src/ui/feedCreatorIdentity';
import { creatorMoreReelTarget, type CreatorMoreReelTarget } from '@/src/ui/collectionCreatorMore';

const contextCache = new Map<string, FeedCollectionContext>();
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
  const [context, setContext] = useState<FeedCollectionContext | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followPending, setFollowPending] = useState(false);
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
        const next = mapAggregateToFeedCollectionContext(aggregate);
        contextCache.set(collectionId, next);
        if (!cancelled && requestId.current === id) setContext(next);
      })
      .catch(() => {
        if (!cancelled && requestId.current === id) setContext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  const currentContext = context?.collectionId === collectionId ? context : null;

  useEffect(() => {
    if (!user || !collectionId) {
      setIsSaved(false);
      return;
    }
    let cancelled = false;
    void isCollectionSaved(collectionId)
      .then((next) => {
        if (!cancelled) setIsSaved(next);
      })
      .catch(() => {
        if (!cancelled) setIsSaved(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId, user]);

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

  useEffect(() => {
    if (!user || !creatorId) {
      setIsFollowing(false);
      return;
    }
    let cancelled = false;
    void isFollowingCreator(creatorId)
      .then((next) => {
        if (!cancelled) setIsFollowing(next);
      })
      .catch(() => {
        if (!cancelled) setIsFollowing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [creatorId, user]);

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
        if (!prev) return prev;
        const next = { ...prev, counters: patch(prev.counters) };
        contextCache.set(prev.collectionId, next);
        return next;
      });
    },
    [],
  );

  const saveHandler = useCollectionSaveHandler({
    collectionId,
    creatorId: creatorId || null,
    isSaved,
    onOptimisticSave: (next) => {
      setSavePending(true);
      setIsSaved(next);
      patchCounters((c) => bumpCounter(c, 'saves', next ? 1 : -1));
    },
    onRollback: (previous) => {
      setIsSaved(previous);
      setSavePending(false);
      patchCounters((c) => bumpCounter(c, 'saves', previous ? 1 : -1));
    },
  });

  const followHandler = useCreatorFollowHandler({
    creatorId,
    username: username ?? '',
    isSelf,
    isFollowing,
    onOptimisticFollow: (next) => {
      setFollowPending(true);
      setIsFollowing(next);
    },
    onRollback: (previous) => {
      setIsFollowing(previous);
      setFollowPending(false);
    },
  });

  const onSavePress = useCallback(async () => {
    if (!collectionId) return;
    setSavePending(true);
    try {
      await saveHandler();
      const fresh = mapAggregateToFeedCollectionContext(await fetchCollectionById(collectionId));
      contextCache.set(collectionId, fresh);
      setContext((current) => current?.collectionId === collectionId ? fresh : current);
    } catch {
      // The save handler already reconciles membership; keep the existing card
      // if refreshing the optional counter projection is temporarily unavailable.
    } finally {
      setSavePending(false);
    }
  }, [collectionId, saveHandler]);

  const onFollowPress = useCallback(async () => {
    if (!creatorId) {
      Alert.alert('Follow', 'Open this creator profile to follow.');
      return;
    }
    try {
      await followHandler();
    } finally {
      setFollowPending(false);
    }
  }, [creatorId, followHandler]);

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
    isLiked: reelLike.liked,
    likeCount: reelLike.likeCount,
    likePending: reelLike.likePending,
    onLikePress: reelLike.onLikePress,
    canSaveShare: Boolean(collectionId),
    isSaved,
    savePending,
    onSavePress,
    onSharePress,
    savesCount: counters.saves,
    sharesCount: counters.shares,
    viewsCount: counters.views,
    moreFromCreator,
  };
}
