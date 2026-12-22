import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { CollectionPageHeader } from '@/components/collection/CollectionPageHeader';
import { CollectionPageSkeleton } from '@/components/collection/CollectionPageSkeleton';
import { CollectionScreen } from '@/components/collection/CollectionScreen';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { CollectionApiError } from '@/src/services/collectionApi';
import { useCollectionSaveHandler } from '@/src/services/collectionSaveOrchestration';
import { loadCollectionDetail } from '@/src/services/collectionHydration';
import { useRecordCollectionView } from '@/src/services/collectionViewTracking';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import { shareCollection } from '@/src/services/shareLinks';
import { softCanvasGradient } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import {
  hasDetailContent,
  resolveContentLoadState,
  resourceIdentity,
  retainLoadedContent,
} from '@/src/ui/contentLoadState';

export default function CollectionPageRoute() {
  const router = useRouter();
  const { user } = useAuth();
  const { tokens, isLight } = useThemeMode();
  const params = useLocalSearchParams<{ collectionId?: string | string[] }>();
  const collectionId = Array.isArray(params.collectionId)
    ? params.collectionId[0]
    : params.collectionId;

  const [detail, setDetail] = useState<CollectionDetailViewModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const loadedIdentityRef = useRef<string | null>(null);
  const requestIdentity = resourceIdentity(collectionId);

  const sequence = useRef({value:0}).current;
  const load = useCallback(async () => {
    const request = ++sequence.value;
    if (!collectionId?.trim()) {
      loadedIdentityRef.current = null;
      setDetail(null);
      setNotFound(true);
      setLoading(false);
      return;
    }
    const keep = retainLoadedContent(requestIdentity, loadedIdentityRef.current);
    if (!keep) {
      setDetail(null);
      loadedIdentityRef.current = null;
    }
    setLoading(true);
    setError(null);
    setNotFound(false);
    try {
      const next = await loadCollectionDetail(collectionId.trim());
      if (request !== sequence.value) return;
      loadedIdentityRef.current = requestIdentity;
      setDetail(next);
    } catch (e) {
      if (request !== sequence.value) return;
      if (!keep) {
        setDetail(null);
        loadedIdentityRef.current = null;
      }
      if (e instanceof CollectionApiError && e.statusCode === 404) {
        setNotFound(true);
      } else {
        setError(apiFailureMessage(e));
      }
    } finally {
      if (request === sequence.value) setLoading(false);
    }
  }, [collectionId, requestIdentity, sequence]);

  useEffect(() => {
    void load();
    return () => { ++sequence.value; };
  }, [load, sequence]);

  useRecordCollectionView({
    collectionId: detail?.collectionId,
    creatorId: detail?.creator.id,
    surface: 'collection_page',
    enabled: Boolean(detail),
  });

  const {isSaved, savePending, onSavePress} = useCollectionSaveHandler({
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
        surface: 'collection_page',
      });
    } catch (e) {
      Alert.alert('Share', apiFailureMessage(e));
    }
  }, [detail]);

  const message = [typeStyle(tokens, 'bodyMuted'), { textAlign: 'center' as const }];
  const shell = (body: React.ReactNode) => (
    <View style={styles.root}>
      <LinearGradient colors={[...softCanvasGradient(tokens)]} style={StyleSheet.absoluteFill} />
      <CollectionPageHeader title="Shop" />
      <View style={[styles.centered, { padding: tokens.space.lg, gap: tokens.space.sm }]}>{body}</View>
    </View>
  );

  const loadState = resolveContentLoadState({
    hasContent: hasDetailContent(detail != null),
    fetching: loading,
    error: Boolean(error),
  });

  if (loadState === 'skeleton') {
    return (
      <View style={styles.root}>
        <LinearGradient colors={[...softCanvasGradient(tokens)]} style={StyleSheet.absoluteFill} />
        <CollectionPageHeader title="Shop" />
        <CollectionPageSkeleton />
      </View>
    );
  }

  if (notFound) {
    return shell(
      <>
        <Text style={message}>Collection not found</Text>
        <ActionButton label="Go back" variant="secondary" onPress={() => router.back()} />
      </>,
    );
  }

  if (!detail) {
    return shell(<FailureState error={error} title="Couldn’t load collection" onRetry={()=>void load()} />);
  }

  return (
    <View style={{flex:1}}>
    {error ? <FailureState error={error} variant="inline" onRetry={()=>void load()} /> : null}
    <CollectionScreen
      collection={detail}
      isLight={isLight}
      isSaved={isSaved}
      savePending={savePending}
      onSavePress={() => void onSavePress()}
      onSharePress={() => void onSharePress()}
      isFollowing={isFollowing}
      followPending={followPending}
      isSelf={isSelf}
      onFollowPress={() => void onFollowPress()}
    />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
