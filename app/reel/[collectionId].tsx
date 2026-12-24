import { METRICS, IMMERSIVE_TOKENS } from '@/src/theme/tokens';
import { MEDIA } from '@/src/theme/palettes';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import CollectionReelFeed from '@/components/feed/CollectionReelFeed';
import { getCollectionReelSession } from '@/src/state/collectionReelSession';
import ReelItem from '@/components/ReelItem';
import { FeedProductSheet } from '@/components/feed/FeedProductSheet';
import { TopBar } from '@/components/chrome/TopBar';
import { useAuth } from '@/contexts/AuthContext';
import {
  mapCollectionDetailToReelViewModel,
  mapReelViewModelToVideo,
} from '@/src/mappers/reelMapper';
import { CollectionApiError } from '@/src/services/collectionApi';
import { useCollectionEngagement } from '@/src/services/collectionEngagement';
import { useCollectionSaveHandler } from '@/src/services/collectionSaveOrchestration';
import { loadCollectionDetail } from '@/src/services/collectionHydration';
import { useRecordCollectionView } from '@/src/services/collectionViewTracking';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import { shareCollection } from '@/src/services/shareLinks';
import { useReelLikeEngagement } from '@/src/services/reelLikeEngagement';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import type { Product } from '@/src/mocks/videos';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

  const params = useLocalSearchParams<{ collectionId?: string | string[] }>();
  const collectionId = Array.isArray(params.collectionId)
    ? params.collectionId[0]
    : params.collectionId;

  const [detail, setDetail] = useState<CollectionDetailViewModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const {saves} = useCollectionEngagement();
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);

  const [baseline, setBaseline] = useState(0);
  const sequence = useRef({value:0}).current;
  const load = useCallback(async () => {
    const request = ++sequence.value;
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
      if (request !== sequence.value) return;
      setBaseline(saves?.confirmedDelta(next.collectionId) ?? 0);
      setDetail(next);
    } catch (e) {
      if (request !== sequence.value) return;
      setDetail(null);
      if (e instanceof CollectionApiError && e.statusCode === 404) {
        setNotFound(true);
      } else {
        setError(apiFailureMessage(e));
      }
    } finally {
      if (request === sequence.value) setLoading(false);
    }
  }, [collectionId, saves, sequence]);

  useEffect(() => {
    void load();
    return () => { ++sequence.value; };
  }, [load, sequence]);

  useRecordCollectionView({
    collectionId: detail?.collectionId,
    creatorId: detail?.creator.id,
    surface: 'focused_reel',
    enabled: Boolean(detail),
  });

  const reelVideo = useMemo(() => {
    if (!detail) return null;
    return mapReelViewModelToVideo(mapCollectionDetailToReelViewModel(detail));
  }, [detail]);
  const reelLike = useReelLikeEngagement(reelVideo ?? undefined, 'focused_reel');

  const {isSaved, savePending, onSavePress, saveDelta} = useCollectionSaveHandler({
    collectionId: detail?.collectionId ?? '',
    creatorId: detail?.creator.id ?? null,
  });

  const isSelf = Boolean(user && detail && user.id === detail.creator.id);

  const {isFollowing, followPending, onFollowPress} = useCreatorFollowHandler({
    creatorId: detail?.creator.id ?? '',
    username: detail?.creator.username ?? '',
    isSelf,
  });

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

  const { text, textMuted: muted } = IMMERSIVE_TOKENS;

  if (loading) {
    return (
      <View style={styles.root}>
        <LinearGradient colors={MEDIA.reel} style={StyleSheet.absoluteFill} />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={IMMERSIVE_TOKENS.text} />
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
        <LinearGradient colors={MEDIA.reel} style={StyleSheet.absoluteFill} />
        <View style={styles.centered}>
          <Text style={[styles.message, { color: text }]}>Collection unavailable</Text>
          <Pressable onPress={() => router.back()} style={styles.action}>
            <Text style={{ color: muted, fontWeight: METRICS.fontWeight.bold }}>Go back</Text>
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

  if (detail && !reelVideo?.url) return <Redirect href={('/collection/' + detail.collectionId) as never} />;
  if (error || !detail || !reelVideo) {
    return (
      <View style={styles.root}>
        <LinearGradient colors={MEDIA.reel} style={StyleSheet.absoluteFill} />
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
        like={reelLike.reelId ? {
          isLiked: reelLike.liked,
          pending: reelLike.likePending,
          count: reelLike.likeCount,
          onPress: () => void reelLike.onLikePress(),
        } : null}
        save={{
          isSaved,
          pending: savePending,
          count: Math.max(0, detail.counters.saves + saveDelta - baseline),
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
    backgroundColor: IMMERSIVE_TOKENS.surface,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: METRICS.space.lg,
    gap: METRICS.space.sm,
  },
  message: {
    fontSize: METRICS.fontSize.title,
    textAlign: 'center',
  },
  action: {
    padding: METRICS.space.sm,
  },
});
