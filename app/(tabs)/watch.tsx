import { readFailure } from '@/src/ui/apiFailure';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FailureState } from '@/components/status/FailureState';
import { useAuth } from '@/contexts/AuthContext';
import { CollectionExposure } from '@/src/analytics/CollectionExposure';
import { TopBar } from '@/components/chrome/TopBar';
import { FeedProductSheet } from '@/components/feed/FeedProductSheet';
import { FeedTeachHint } from '@/components/feed/FeedTeachHint';
import ReelItem from '@/components/ReelItem';
import { StatusBlock } from '@/components/status/StatusBlock';
import { useThemeMode } from '@/contexts/ThemeContext';
import type { Product, Video } from '@/src/mocks/videos';
import { recordCollectionViewOnce } from '@/src/services/collectionViewTracking';
import { dismissFeedTeach, readFeedTeachDismissed } from '@/src/services/feedTeach';
import { useFeedReelEngagement } from '@/src/services/feedReelEngagement';
import { subscribeFeedReload } from '@/src/services/feedRefresh';
import { fetchFeedPage, fetchProductsForVideo } from '@/src/services/supabase';
import {
  classifyFeedLoadFailure,
  FEED_COPY,
  feedFailureCopy,
  type FeedFailureKind,
} from '@/src/ui/feedLoadState';
import {
  feedReelAnnouncement,
  shouldShowFeedTeach,
} from '@/src/ui/feedA11y';
import { FEED_VIEWABILITY_HOLD_MS } from '@/src/ui/feedPlaybackTiming';
import { windowFeedPage, pickActiveFeedIndex, type FeedCursor } from '@/src/ui/feedQuery';
import { useIsFocused } from '@react-navigation/native';
import { feedItemLayout, nextFeedThumbnailUrl, preserveFeedIndex } from '@/src/ui/feedViewport';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, AppState, FlatList, RefreshControl, StyleSheet, View, type ViewToken } from 'react-native';
import { Text } from '@/components/ui/Text';

const WINDOW_HEIGHT = Dimensions.get('window').height;

export default function WatchScreen() {
  const {user} = useAuth();
  return <WatchFeed key={user?.id ?? 'guest'} />;
}

function WatchFeed() {
  const { tokens } = useThemeMode();
  const isFocused = useIsFocused();
  const [isForeground, setIsForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setIsForeground(state === 'active'));
    return () => subscription.remove();
  }, []);
  const tabBarHeight = useBottomTabBarHeight();
  const [activeIndex, setActiveIndex] = useState(0);
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
  const [issue, setIssue] = useState<{ more: boolean; message: string } | null>(null);
  const [failureKind, setFailureKind] = useState<FeedFailureKind | null>(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [teachDismissed, setTeachDismissed] = useState<boolean | null>(null);
  const [feedGeneration, setFeedGeneration] = useState(0);
  const hasLoadedOnce = useRef(false);
  const cursorRef = useRef<FeedCursor | null>(null);
  const requestGenerationRef = useRef(0);
  const hasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const refreshingPageRef = useRef(false);
  const productsLoadedRef = useRef(new Set<string>());
  const videosRef = useRef<Video[]>([]);
  const activeVideoIdRef = useRef<string | undefined>(undefined);
  const activeIndexRef = useRef(0);
  const listRef = useRef<FlatList<Video>>(null);
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 90,
    minimumViewTime: FEED_VIEWABILITY_HOLD_MS,
  }).current;

  const itemHeight = viewportHeight > 0 ? viewportHeight : WINDOW_HEIGHT;
  const activeVideo = videos[activeIndex];
  const engagement = useFeedReelEngagement(activeVideo);

  const applyVideoRows = useCallback(
    (next: Video[]) => {
      const nextIndex = preserveFeedIndex({
        previousId: activeVideoIdRef.current,
        previousIndex: activeIndexRef.current,
        nextIds: next.map((row) => row.id),
      });
      videosRef.current = next;
      setVideos(next);
      setActiveIndex(nextIndex);
      setFailureKind(null);
      if (hasLoadedOnce.current && next.length > 0) {
        requestAnimationFrame(() => {
          try {
            listRef.current?.scrollToIndex({ index: nextIndex, animated: false });
          } catch {
            listRef.current?.scrollToOffset({
              offset: feedItemLayout(itemHeight, nextIndex).offset,
              animated: false,
            });
          }
        });
      }
    },
    [itemHeight],
  );

  const loadFromSupabase = useCallback(
    async (opts: { showFullScreenSpinner: boolean; isCancelled?: () => boolean }) => {
      const { showFullScreenSpinner, isCancelled } = opts;
      const requestGeneration = ++requestGenerationRef.current;
      refreshingPageRef.current = true;
      setIssue(null);
      try {
        if (showFullScreenSpinner) setLoading(true);
        productsLoadedRef.current.clear();
        setFeedGeneration((generation) => generation + 1);
        const page = await fetchFeedPage(null);
        if (isCancelled?.() || requestGeneration !== requestGenerationRef.current) return;
        cursorRef.current = page.nextCursor;
        hasMoreRef.current = page.hasMore;
        applyVideoRows(page.videos);
      } catch (error) {
        if (isCancelled?.() || requestGeneration !== requestGenerationRef.current) return;
        const kind = classifyFeedLoadFailure(error);
        const failure = readFailure(error, 'Couldn’t refresh Watch.');
        if (failure.retain && hasLoadedOnce.current && videosRef.current.length > 0) {
          setIssue({ more: false, message: failure.message });
          setFailureKind(null);
        } else {
          setFailureKind(kind);
          videosRef.current = [];
          setVideos([]);
        }
      } finally {
        if (isCancelled?.() || requestGeneration !== requestGenerationRef.current) return;
        refreshingPageRef.current = false;
        setRefreshing(false);
        hasLoadedOnce.current = true;
        if (showFullScreenSpinner) setLoading(false);
      }
    },
    [applyVideoRows],
  );

  useEffect(() => {
    let cancelled = false;
    void loadFromSupabase({
      showFullScreenSpinner: true,
      isCancelled: () => cancelled,
    });
    return () => {
      cancelled = true;
      requestGenerationRef.current += 1;
    };
    // Once: switching tabs must not refetch or jump to item 0.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return subscribeFeedReload(reason => {
      if (reason === 'visibility') {
        videosRef.current = [];
        setVideos([]);
      }
      void loadFromSupabase({ showFullScreenSpinner: reason === 'visibility' });
    });
  }, [loadFromSupabase]);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
    activeVideoIdRef.current = videos[activeIndex]?.id;
  }, [activeIndex, videos]);

  const activePlaybackId = videos[activeIndex]?.id ?? null;
  useEffect(() => {
    if (!__DEV__) return;
    console.log(
      '[Mystash:Playback]',
      JSON.stringify({
        event: 'active',
        index: activeIndex,
        id: activePlaybackId,
        viewabilityHoldMs: FEED_VIEWABILITY_HOLD_MS,
        at: Date.now(),
      }),
    );
  }, [activeIndex, activePlaybackId]);

  const activeFeedVideoId = videos[activeIndex]?.id;
  useEffect(() => {
    if (!activeFeedVideoId || productsLoadedRef.current.has(activeFeedVideoId)) return;
    productsLoadedRef.current.add(activeFeedVideoId);
    let cancelled = false;
    void fetchProductsForVideo(activeFeedVideoId).then((products) => {
      if (cancelled || products.length === 0) return;
      setVideos((prev) => {
        const next = prev.map((row) =>
          row.id === activeFeedVideoId
            ? { ...row, products, product_name: products[0]?.name || row.product_name }
            : row,
        );
        videosRef.current = next;
        return next;
      });
    });
    return () => {
      cancelled = true;
      productsLoadedRef.current.delete(activeFeedVideoId);
    };
  }, [activeFeedVideoId, feedGeneration]);

  /** Same Collection view path as /collection and /reel — identity is video.collection_id only. */

  useEffect(() => {
    const video = videos[activeIndex];
    if (!video || !isFocused || !isForeground) return;
    const collectionId = video.collection_id?.trim();
    if (!collectionId) return;
    recordCollectionViewOnce({
      collectionId,
      creatorId: video.curator_id ?? null,
      surface: 'home_reel',
    });
  }, [activeIndex, videos, isFocused, isForeground]);

  useEffect(() => {
    const uri = nextFeedThumbnailUrl(videos, activeIndex);
    if (!uri) return;
    void Image.prefetch(uri);
  }, [activeIndex, videos]);

  useEffect(() => {
    void readFeedTeachDismissed().then(setTeachDismissed);
  }, []);

  const persistTeachDismiss = useCallback(() => {
    setTeachDismissed(true);
    void dismissFeedTeach();
  }, []);

  useEffect(() => {
    if (activeIndex > 0 && teachDismissed === false) persistTeachDismiss();
  }, [activeIndex, persistTeachDismiss, teachDismissed]);

  const [inspect, setInspect] = useState<{ video: Video; product: Product } | null>(null);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const index = pickActiveFeedIndex(
        viewableItems.map((token) => ({
          index: token.index,
          isViewable: Boolean(token.isViewable),
        })),
      );
      if (index != null) {
        const visible = viewableItems.find(token => token.index === index && token.isViewable);
        if (!visible || videosRef.current[index]?.id !== visible.item?.id) return;
        activeIndexRef.current = index;
        activeVideoIdRef.current = visible.item.id;
        setActiveIndex(index);
      }
    },
  ).current;

  const loadMore = useCallback(() => {
    if (!isFocused || !hasMoreRef.current || loadingMoreRef.current || refreshingPageRef.current || !hasLoadedOnce.current) return;
    loadingMoreRef.current = true;
    setIssue(null);
    const generation = requestGenerationRef.current;
    void fetchFeedPage(cursorRef.current)
      .then((page) => {
        if (generation !== requestGenerationRef.current) return;
        const window = windowFeedPage(videosRef.current, page.videos, activeIndexRef.current);
        if (!window) return;
        cursorRef.current = page.nextCursor;
        hasMoreRef.current = page.hasMore;
        if (!page.videos.length) return;
        if (window.removed) {
          applyVideoRows(window.rows);
        } else {
          videosRef.current = window.rows;
          setVideos(window.rows);
        }
      })
      .catch((error) => {
        if (generation !== requestGenerationRef.current) return;
        const failure = readFailure(error, 'Couldn’t load more videos.');
        if (!failure.retain) {
          setFailureKind(classifyFeedLoadFailure(error));
          videosRef.current = [];
          setVideos([]);
          return;
        }
        setIssue({ more: true, message: failure.message });
      })
      .finally(() => {
        loadingMoreRef.current = false;
      });
  }, [isFocused, applyVideoRows]);

  const handleProductPress = useCallback((video: Video, product: Product) => {
    setInspect({ video, product });
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadFromSupabase({ showFullScreenSpinner: false });
  }, [loadFromSupabase]);

  const renderItem = useCallback(
    ({ item, index }: { item: Video; index: number }) => {
      const active = index === activeIndex && isFocused && isForeground;
      return (
        <CollectionExposure collectionId={item.collection_id} style={{ height: itemHeight, width: '100%' }}>
          <ReelItem
            video={item}
            isActive={active}
            onProductPress={(product) => handleProductPress(item, product)}
            bottomChromeInset={tabBarHeight}
            follow={
              active && engagement.showFollow
                ? {
                    isFollowing: engagement.isFollowing,
                    pending: engagement.followPending,
                    onPress: () => void engagement.onFollowPress(),
                  }
                : null
            }
            like={
              active && engagement.showLike
                ? {
                    isLiked: engagement.isLiked,
                    pending: engagement.likePending,
                    count: engagement.likeCount,
                    onPress: () => void engagement.onLikePress(),
                  }
                : null
            }
            save={
              active && engagement.canSaveShare
                ? {
                    isSaved: engagement.isSaved,
                    pending: engagement.savePending,
                    count: engagement.savesCount,
                    onPress: () => void engagement.onSavePress(),
                  }
                : null
            }
            share={
              active && engagement.canSaveShare
                ? {
                    count: engagement.sharesCount,
                    onPress: () => void engagement.onSharePress(),
                    accessibilityLabel: 'Share collection',
                  }
                : null
            }
            creatorAvatarUrl={active ? engagement.avatarUrl : undefined}
            creatorUsername={active ? engagement.username : undefined}
            creatorDisplayName={active ? engagement.displayName : undefined}
            moreFromCreator={active ? engagement.moreFromCreator : null}
          />
        </CollectionExposure>
      );
    },
    [
      activeIndex,
      isFocused,
      isForeground,
      engagement.avatarUrl,
      engagement.canSaveShare,
      engagement.displayName,
      engagement.followPending,
      engagement.isFollowing,
      engagement.isLiked,
      engagement.isSaved,
      engagement.likeCount,
      engagement.likePending,
      engagement.showLike,
      engagement.onLikePress,
      engagement.onFollowPress,
      engagement.onSavePress,
      engagement.onSharePress,
      engagement.savePending,
      engagement.savesCount,
      engagement.sharesCount,
      engagement.showFollow,
      engagement.username,
      engagement.moreFromCreator,
      handleProductPress,
      itemHeight,
      tabBarHeight,
    ],
  );

  const keyExtractor = useCallback((item: Video) => item.id, []);
  const getItemLayout = useCallback(
    (_data: ArrayLike<Video> | null | undefined, index: number) => feedItemLayout(itemHeight, index),
    [itemHeight],
  );

  const announcement = feedReelAnnouncement({
    title: activeVideo?.video_title || activeVideo?.product_name,
    creatorName: engagement.displayName,
  });
  const showTeach = shouldShowFeedTeach({
    dismissed: teachDismissed,
    activeIndex,
    feedReady: !loading && videos.length > 0,
  });

  const chrome = <TopBar mode="immersive" showBack={false} />;

  const retry = () => {
    const showSpinner = !hasLoadedOnce.current || videosRef.current.length === 0;
    if (showSpinner) setLoading(true);
    setRefreshing(true);
    void loadFromSupabase({ showFullScreenSpinner: showSpinner });
  };

  const onViewportLayout = (event: { nativeEvent: { layout: { height: number } } }) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (next > 0 && next !== viewportHeight) setViewportHeight(next);
  };

  if (loading) {
    return (
      <View style={{ flex: 1 }} onLayout={onViewportLayout}>
        <StatusBlock kind="loading" fill message={FEED_COPY.loadingMessage} />
        {chrome}
      </View>
    );
  }

  if (videos.length === 0) {
    const copy = failureKind ? feedFailureCopy(failureKind) : FEED_COPY.empty;
    return (
      <View style={{ flex: 1 }} onLayout={onViewportLayout}>
        <StatusBlock
          kind={failureKind ? 'error' : 'empty'}
          fill
          title={copy.title}
          message={copy.message}
          actionLabel={copy.actionLabel}
          onAction={retry}
        />
        {chrome}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }} onLayout={onViewportLayout}>
      <FlatList
        ref={listRef}
        data={videos}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        pagingEnabled
        snapToInterval={itemHeight}
        snapToAlignment="start"
        disableIntervalMomentum
        decelerationRate="fast"
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews
        maxToRenderPerBatch={2}
        windowSize={3}
        initialNumToRender={2}
        onEndReached={issue ? undefined : loadMore}
        onEndReachedThreshold={0.8}
        extraData={`${activeIndex}:${itemHeight}:${engagement.showFollow}:${engagement.isFollowing}:${engagement.followPending}:${engagement.showLike}:${engagement.likePending}:${engagement.savePending}:${engagement.isLiked}:${engagement.likeCount}:${engagement.isSaved}:${engagement.savesCount}:${engagement.sharesCount}:${engagement.moreFromCreator?.collectionId ?? ''}`}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={tokens.color.primary}
          />
        }
        getItemLayout={getItemLayout}
        onScrollToIndexFailed={({ index }) => {
          listRef.current?.scrollToOffset({
            offset: feedItemLayout(itemHeight, index).offset,
            animated: false,
          });
        }}
      />
      <FeedProductSheet
        visible={inspect != null}
        video={inspect?.video ?? null}
        product={inspect?.product ?? null}
        onClose={() => setInspect(null)}
      />
      {announcement ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="text"
          style={styles.srOnly}
        >
          {announcement}
        </Text>
      ) : null}
      <FeedTeachHint visible={showTeach} onDismiss={persistTeachDismiss} />
      {chrome}
      {issue && (!issue.more || activeIndex === videos.length - 1) && (
        <View style={{ position: 'absolute', top: insets.top + tokens.space.sm,
          left: tokens.space.screenGutter, right: tokens.space.screenGutter }}>
          <FailureState variant="inline" error={issue.message} onRetry={issue.more ? loadMore : onRefresh} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
});
