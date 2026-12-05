import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import CollectionReelFeed from '@/components/feed/CollectionReelFeed';
import { getCollectionReelSession } from '@/src/state/collectionReelSession';
import ReelItem from '@/components/ReelItem';
import { FeedProductSheet } from '@/components/feed/FeedProductSheet';
import { TopBar } from '@/components/chrome/TopBar';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import {
  mapCollectionDetailToReelViewModel,
  mapReelViewModelToVideo,
} from '@/src/mappers/reelMapper';
import { CollectionApiError } from '@/src/services/collectionApi';
import { useCollectionSaveHandler } from '@/src/services/collectionSaveOrchestration';
import { loadCollectionDetail } from '@/src/services/collectionHydration';
import { useRecordCollectionView } from '@/src/services/collectionViewTracking';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import { isCollectionSaved, isFollowingCreator } from '@/src/services/engagementApi';
import { shareCollection } from '@/src/services/shareLinks';
import { useReelLikeEngagement } from '@/src/services/reelLikeEngagement';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import type { Product } from '@/src/mocks/videos';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { appAlerts as Alert } from '@/src/ui/appAlert';

export default function ReelHost() {
  const params = useLocalSearchParams<{ collectionId?: string; session?: string }>();
  const session = typeof params.session === 'string' ? getCollectionReelSession(params.session) : null;
  return session ? <CollectionReelFeed key={params.session} sourceSession={session} /> : <FocusedReelHost key={String(params.collectionId)} />;
}

/**
 * Focused Reel host — loads Collection on demand, maps to ReelViewModel,
 * and reuses the existing Reel stack (no Home/Creator/Search Reel forks).
 * Save/Share use the same Engagement orchestration as Collection page.
 */
function FocusedReelHost() {
  const router = useRouter();
  const { user } = useAuth();
  const { mode } = useThemeMode();
  const isLight = mode === 'titanium';
  const params = useLocalSearchParams<{ collectionId?: string | string[] }>();
  const collectionId = Array.isArray(params.collectionId)
    ? params.collectionId[0]
    : params.collectionId;

  const [detail, setDetail] = useState<CollectionDetailViewModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followPending, setFollowPending] = useState(false);

  const load = useCallback(async () => {
    if (!collectionId?.trim()) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const next = await loadCollectionDetail(collectionId.trim());
      setDetail(next);
      if (user) {
        try {
          setIsSaved(await isCollectionSaved(next.collectionId));
        } catch {
          setIsSaved(false);
        }
      } else {
        setIsSaved(false);
      }
    } catch (e) {
      setDetail(null);
      if (e instanceof CollectionApiError && e.statusCode === 404) {
        setNotFound(true);
      } else {
        setError(apiFailureMessage(e));
      }
    } finally {
      setLoading(false);
    }
  }, [collectionId, user]);

  useEffect(() => {
    void load();
  }, [load]);

  useRecordCollectionView({
    collectionId: detail?.collectionId,
    creatorId: detail?.creator.id,
    surface: 'focused_reel',
    enabled: Boolean(detail),
  });

  useEffect(() => {
    if (!user || !detail?.creator.id) {
      setIsFollowing(false);
      return;
    }
    let cancelled = false;
    void isFollowingCreator(detail.creator.id)
      .then((next) => {
        if (!cancelled) setIsFollowing(next);
      })
      .catch(() => {
        if (!cancelled) setIsFollowing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail?.creator.id, user]);

  const reelVideo = useMemo(() => {
    if (!detail) return null;
    return mapReelViewModelToVideo(mapCollectionDetailToReelViewModel(detail));
  }, [detail]);
  const reelLike = useReelLikeEngagement(reelVideo ?? undefined, 'focused_reel');

  const saveHandler = useCollectionSaveHandler({
    collectionId: detail?.collectionId ?? '',
    creatorId: detail?.creator.id ?? null,
    isSaved,
    onOptimisticSave: (next) => {
      setSavePending(true);
      setIsSaved(next);
    },
    onRollback: (previous) => {
      setIsSaved(previous);
      setSavePending(false);
    },
  });

  const isSelf = Boolean(user && detail && user.id === detail.creator.id);

  const followHandler = useCreatorFollowHandler({
    creatorId: detail?.creator.id ?? '',
    username: detail?.creator.username ?? '',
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

  const onFollowPress = useCallback(async () => {
    try {
      await followHandler();
    } finally {
      setFollowPending(false);
    }
  }, [followHandler]);

  const onSavePress = useCallback(async () => {
    if (!detail) return;
    setSavePending(true);
    try {
      await saveHandler();
    } finally {
      setSavePending(false);
    }
  }, [detail, saveHandler]);

  const onSharePress = useCallback(async () => {
    if (!detail) return;
    try {
      await shareCollection({
        collectionId: detail.collectionId,
        title: detail.title,
        creatorId: detail.creator.id,
        surface: 'focused_reel',
      });
    } catch (e) {
      Alert.alert('Share', apiFailureMessage(e));
    }
  }, [detail]);

  const text = isLight ? '#1A1A1B' : '#F8FAFC';
  const muted = isLight ? '#4E5257' : '#AEB8C5';

  if (loading) {
    return (
      <View style={styles.root}>
        <LinearGradient colors={['#05070A', '#0A0E14', '#05070A']} style={StyleSheet.absoluteFill} />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#F8FAFC" />
        </View>
        <TopBar
          mode="immersive"
          showBack
          backAccessibilityLabel="Close reel"
          onBack={() => router.back()}
        />
      </View>
    );
  }

  if (notFound) {
    return (
      <View style={styles.root}>
        <LinearGradient colors={['#05070A', '#0A0E14', '#05070A']} style={StyleSheet.absoluteFill} />
        <View style={styles.centered}>
          <Text style={[styles.message, { color: text }]}>Collection unavailable</Text>
          <Pressable onPress={() => router.back()} style={styles.action}>
            <Text style={{ color: muted, fontWeight: '700' }}>Go back</Text>
          </Pressable>
        </View>
        <TopBar
          mode="immersive"
          showBack
          backAccessibilityLabel="Close reel"
          onBack={() => router.back()}
        />
      </View>
    );
  }

  if (error || !detail || !reelVideo) {
    return (
      <View style={styles.root}>
        <LinearGradient colors={['#05070A', '#0A0E14', '#05070A']} style={StyleSheet.absoluteFill} />
        <FailureState error={error} title="Couldn’t load this reel" variant="immersive" onRetry={()=>void load()} fill />
        <TopBar
          mode="immersive"
          showBack
          backAccessibilityLabel="Close reel"
          onBack={() => router.back()}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ReelItem
        video={reelVideo}
        isActive
        onProductPress={(product) => setInspectProduct(product)}
        follow={
          detail.creator.id && !isSelf
            ? {
                isFollowing,
                pending: followPending,
                onPress: () => void onFollowPress(),
              }
            : null
        }
        like={{
          isLiked: reelLike.liked,
          pending: reelLike.likePending,
          count: reelLike.likeCount,
          onPress: () => void reelLike.onLikePress(),
        }}
        save={{
          isSaved,
          pending: savePending,
          count: detail.counters.saves,
          onPress: () => void onSavePress(),
        }}
        share={{
          count: 0,
          onPress: () => void onSharePress(),
          accessibilityLabel: 'Share collection',
        }}
        creatorAvatarUrl={detail.creator.avatarUrl}
        creatorUsername={detail.creator.username}
        creatorDisplayName={
          detail.creator.displayName ??
          (detail.creator.username ? `@${detail.creator.username}` : undefined)
        }
      />
      <FeedProductSheet
        visible={inspectProduct != null}
        video={reelVideo}
        product={inspectProduct}
        onClose={() => setInspectProduct(null)}
      />
      <TopBar
        mode="immersive"
        showBack
        backAccessibilityLabel="Close reel"
        onBack={() => router.back()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#05070A',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  message: {
    fontSize: 16,
    textAlign: 'center',
  },
  action: {
    padding: 12,
  },
});
