import { requestFeedReload } from '@/src/services/feedRefresh';
import { BlockedProfileError } from '@/src/services/userApi';
import { supabase } from '@/src/services/supabase';
import { EmptyState } from '@/components/status/EmptyState';
import { ProfileReportSheet } from '@/components/creator/ProfileReportSheet';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import { useMeasuredOpen } from '@/src/analytics/hooks';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, usePathname, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { OverflowMenu } from '@/components/chrome/OverflowMenu';
import { TopBar } from '@/components/chrome/TopBar';
import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { CreatorProfile } from '@/components/creator/CreatorProfile';
import { ProfileHeaderSkeleton } from '@/components/profile/ProfileHeaderSkeleton';
import { SkeletonGrid } from '@/components/status/SkeletonStack';
import type { CreatorProfileTab } from '@/components/creator/CreatorProfileHeader';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { mapCreatorProductToCatalogViewModel } from '@/src/mappers/creatorProductMapper';
import { pageCanvasGradient } from '@/src/theme/tokens';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import {
  PROFILE_VIDEO_GRID_ASPECT,
  PROFILE_VIDEO_GRID_COLUMNS,
  PROFILE_VIDEO_GRID_GAP,
} from '@/src/ui/personalProfile';
import { productPagePath } from '@/src/ui/productPage';
import { reconcilePublicCollectionCount } from '@/src/ui/publicCreatorProfile';
import {
  listCreatorCollections,
  listCreatorProducts,
} from '@/src/services/collectionApi';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import { isFollowingCreator } from '@/src/services/engagementApi';
import { useProductAddToCartHandler } from '@/src/services/productActionOrchestration';
import { shareCreatorProfile } from '@/src/services/shareLinks';
import { fetchPublicCreatorByUsername, UserApiError } from '@/src/services/userApi';
import {
  hasDetailContent,
  resolveContentLoadState,
  resourceIdentity,
  retainLoadedContent,
} from '@/src/ui/contentLoadState';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CreatorViewModel } from '@/src/types/creator';

export default function CreatorProfileScreen() {
  const router = useRouter();
  const creatorRoute = usePathname().startsWith('/notifications/') ? '/notifications/creator' : '/creator';
  const { tokens, isLight } = useThemeMode();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ username?: string | string[]; tab?: string | string[] }>();
  const usernameParam = Array.isArray(params.username) ? params.username[0] : params.username;
  const tabParam = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const initialTab: CreatorProfileTab = tabParam === 'products' ? 'products' : 'collections';

  const [creator, setCreator] = useState<CreatorViewModel | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  useMeasuredOpen('creator.profile_opened','creator',!profileLoading?creator?.userId:undefined);

  const [activeTab, setActiveTab] = useState<CreatorProfileTab>(initialTab);
  const [collections, setCollections] = useState<CollectionViewModel[]>([]);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionsLoadingMore, setCollectionsLoadingMore] = useState(false);
  const [collectionsError, setCollectionsError] = useState<string | null>(null);
  const [collectionsCursor, setCollectionsCursor] = useState<string | null>(null);

  const [products, setProducts] = useState<CatalogProductViewModel[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsLoadingMore, setProductsLoadingMore] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productsCursor, setProductsCursor] = useState<string | null>(null);
  const [productsLoaded, setProductsLoaded] = useState(false);

  const [blockedTarget, setBlockedTarget] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const changingBlock = useRef(false);
  const [blockPending, setBlockPending] = useState(false);
  const [followPending, setFollowPending] = useState(false);

  const onAddToCart = useProductAddToCartHandler();
  const loadGen = useRef(0);
  const loadedIdentityRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (username: string) => {
    const gen = ++loadGen.current;
    const keep = retainLoadedContent(resourceIdentity(`${user?.id ?? 'guest'}:${username}`), loadedIdentityRef.current);
    if (!keep) {
      setCreator(null);
      loadedIdentityRef.current = null;
      setCollections([]);
      setProducts([]);
    }
    setBlockedTarget(null);
    setReportOpen(false);
    setProfileLoading(true);
    setProfileError(null);
    setNotFound(false);
    setActiveTab(tabParam === 'products' ? 'products' : 'collections');
    setProducts([]);
    setProductsLoaded(false);
    setProductsCursor(null);
    try {
      const profile = await fetchPublicCreatorByUsername(username);
      if (gen !== loadGen.current) return;
      loadedIdentityRef.current = resourceIdentity(`${user?.id ?? 'guest'}:${username}`);
      setCreator(profile);
      setProfileLoading(false);

      if (user && user.id !== profile.userId) {
        try {
          const following = await isFollowingCreator(profile.userId);
          if (gen !== loadGen.current) return;
          setCreator((prev) => (prev ? { ...prev, isFollowing: following } : prev));
        } catch {
          /* ignore follow status errors */
        }
      }
    } catch (e) {
      if (gen !== loadGen.current) return;
      if (e instanceof BlockedProfileError) {
        setCreator(null);
        setBlockedTarget(e.target);
        setProfileLoading(false);
        return;
      }
      if (e instanceof UserApiError && e.statusCode === 301 && e.redirectToUsername) {
        router.replace(`${creatorRoute}/${encodeURIComponent(e.redirectToUsername)}` as Href);
        return;
      }
      setProfileLoading(false);
      if (e instanceof UserApiError && e.statusCode === 404) {
        setCreator(null);
        setNotFound(true);
        setProfileError(null);
      } else {
        setProfileError(apiFailureMessage(e));
      }
    }
  }, [creatorRoute, router, tabParam, user]);

  const loadCollections = useCallback(
    async (creatorId: string, cursor?: string | null, append = false) => {
      if (append) setCollectionsLoadingMore(true);
      else {
        setCollectionsLoading(true);
        setCollectionsError(null);
      }
      try {
        const page = await listCreatorCollections(creatorId, {
          limit: 20,
          cursor: cursor ?? null,
        });
        setCollections((prev) => {
          const merged = append ? [...prev, ...page.collections] : page.collections;
          const loadedCount = merged.length;
          setCreator((current) =>
            current
              ? {
                  ...current,
                  collectionCount: reconcilePublicCollectionCount(
                    current.collectionCount,
                    loadedCount,
                  ),
                }
              : current,
          );
          return merged;
        });
        setCollectionsCursor(page.nextCursor);
      } catch (e) {
        setCollectionsError(apiFailureMessage(e));
      } finally {
        setCollectionsLoading(false);
        setCollectionsLoadingMore(false);
      }
    },
    [],
  );

  const loadProducts = useCallback(
    async (creatorId: string, cursor?: string | null, append = false) => {
      if (append) setProductsLoadingMore(true);
      else {
        setProductsLoading(true);
        setProductsError(null);
      }
      try {
        const page = await listCreatorProducts(creatorId, {
          limit: 20,
          cursor: cursor ?? null,
        });
        const mapped = page.products.map(mapCreatorProductToCatalogViewModel);
        setProducts((prev) => (append ? [...prev, ...mapped] : mapped));
        setProductsCursor(page.nextCursor);
        setProductsLoaded(true);
      } catch (e) {
        setProductsError(apiFailureMessage(e));
      } finally {
        setProductsLoading(false);
        setProductsLoadingMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!usernameParam?.trim()) {
      setNotFound(true);
      setProfileLoading(false);
      return;
    }
    void loadProfile(usernameParam.trim());
  }, [usernameParam, loadProfile]);

  useEffect(() => {
    if (!creator?.userId) return;
    void loadCollections(creator.userId);
  }, [creator?.userId, loadCollections]);

  useEffect(() => {
    if (!creator?.userId || activeTab !== 'products' || productsLoaded) return;
    void loadProducts(creator.userId);
  }, [activeTab, creator?.userId, loadProducts, productsLoaded]);

  const isSelf = Boolean(user && creator && user.id === creator.userId);

  const followHandler = useCreatorFollowHandler({
    creatorId: creator?.userId ?? '',
    username: creator?.username ?? usernameParam ?? '',
    isSelf,
    isFollowing: Boolean(creator?.isFollowing),
    onOptimisticFollow: (next) => {
      setFollowPending(true);
      setCreator((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: next,
              followersCount: Math.max(0, prev.followersCount + (next ? 1 : -1)),
            }
          : prev,
      );
    },
    onRollback: (previous) => {
      setCreator((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: previous,
              followersCount: Math.max(0, prev.followersCount + (previous ? 1 : -1)),
            }
          : prev,
      );
    },
  });

  const onFollowPress = useCallback(async () => {
    await followHandler();
    setFollowPending(false);
  }, [followHandler]);

  const onPressCollection = useCallback(
    (collection: CollectionViewModel) => {
      router.push(collectionTilePressPath(collection.collectionId, {collections, source:{kind:'creator',creatorId:creator?.userId??collection.creator.id}, nextCursor:collectionsCursor}) as Href);
    },
    [router, collections, collectionsCursor, creator?.userId],
  );

  const onPressProduct = useCallback(
    (product: CatalogProductViewModel) => {
      const id = (product.catalogProductId ?? product.id).trim();
      if (!id) return;
      router.push(productPagePath(id) as Href);
    },
    [router],
  );

  const onSharePress = useCallback(async () => {
    if (!creator) return;
    try {
      await shareCreatorProfile({
        username: creator.username,
        displayName: creator.displayName,
        creatorId: creator.userId,
        surface: 'creator_profile',
      });
    } catch (e) {
      Alert.alert('Share', apiFailureMessage(e));
    }
  }, [creator]);

  const onEndReached = useCallback(() => {
    if (!creator) return;
    if (activeTab === 'collections') {
      if (!collectionsCursor || collectionsLoadingMore) return;
      void loadCollections(creator.userId, collectionsCursor, true);
      return;
    }
    if (!productsCursor || productsLoadingMore) return;
    void loadProducts(creator.userId, productsCursor, true);
  }, [
    activeTab,
    collectionsCursor,
    collectionsLoadingMore,
    creator,
    loadCollections,
    loadProducts,
    productsCursor,
    productsLoadingMore,
  ]);

  const onRetry = useCallback(() => {
    if (!creator) return;
    if (activeTab === 'collections') {
      void loadCollections(creator.userId);
      return;
    }
    setProductsLoaded(false);
    void loadProducts(creator.userId);
  }, [activeTab, creator, loadCollections, loadProducts]);

  async function changeBlock(target: string, blocked: boolean) {
    if (changingBlock.current) return;
    changingBlock.current = true;
    setBlockPending(true);
    const generation = loadGen.current;
    try {
      const { error } = await supabase.rpc('set_profile_block', { p_target: target, p_blocked: blocked });
      if (error) throw error;
      requestFeedReload('visibility');
      if (generation !== loadGen.current) return;
      if (blocked) {
        setCreator(null);
        setBlockedTarget(target);
        setCollections([]);
        setProducts([]);
      } else if (usernameParam) {
        await loadProfile(usernameParam);
      }
    } catch {
      Alert.alert('Couldn’t update block', 'Please try again.');
    } finally {
      changingBlock.current = false;
      setBlockPending(false);
    }
  }

  const text = tokens.color.text;
  const muted = tokens.color.textMuted;
  const bg = [...pageCanvasGradient(tokens), tokens.color.canvas] as const;

  return (
    <View style={styles.root}>
      <LinearGradient colors={[...bg]} style={StyleSheet.absoluteFill} />
      <TopBar
        mode="page"
        title={creator ? `@${creator.username}` : 'Creator'}
        showBack
        showBag={false}
        trailing={
          creator && !isSelf && !blockPending ? (
            <OverflowMenu
              accessibilityLabel="More profile actions"
              orientation="vertical"
              bare
              items={[
                {
                  id: 'report',
                  label: 'Report',
                  icon: 'flag-outline',
                  onPress: () => {
                    if (user) setReportOpen(true);
                    else router.push('/(tabs)/profile');
                  },
                },
                {
                  id: 'block',
                  label: 'Block',
                  icon: 'hand-left-outline',
                  destructive: true,
                  onPress: () => {
                    if (!user) { router.push('/(tabs)/profile'); return; }
                    Alert.alert(`Block @${creator.username}?`, 'Your follows will be removed. Your profiles and collections will be hidden from each other while signed in.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Block', style: 'destructive', onPress: () => void changeBlock(creator.userId, true) },
                    ]);
                  },
                },
              ]}
            />
          ) : undefined
        }
      />

      {reportOpen && creator && user && <ProfileReportSheet target={creator.userId} username={creator.username}
        onClose={() => setReportOpen(false)} onSent={() => { setReportOpen(false); Alert.alert('Report received', 'Thank you for letting us know.'); }} />}
      {blockedTarget ? <EmptyState icon="hand-left-outline" title="Profile blocked"
        body="You can unblock this account at any time." action={blockPending ? 'Unblocking…' : 'Unblock account'}
        onAction={() => void changeBlock(blockedTarget, false)} /> : resolveContentLoadState({
        hasContent: hasDetailContent(creator != null),
        fetching: profileLoading,
        error: Boolean(profileError),
      }) === 'skeleton' ? (
        <ScrollView
          contentContainerStyle={{
            paddingTop: tokens.space.md,
            paddingBottom: tokens.space.xxl,
            gap: tokens.space.md,
          }}
        >
          <View style={{ paddingHorizontal: tokens.space.md }}>
            <ProfileHeaderSkeleton />
          </View>
          <SkeletonGrid columns={PROFILE_VIDEO_GRID_COLUMNS} gap={PROFILE_VIDEO_GRID_GAP}>
            <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
            <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
            <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
            <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
            <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
            <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
          </SkeletonGrid>
        </ScrollView>
      ) : notFound ? (
        <View style={styles.centered}>
          <Text style={[styles.stateTitle, { color: text }]}>Creator not found</Text>
          <Text style={[styles.stateBody, { color: muted }]}>
            This profile may be unavailable or the username is incorrect.
          </Text>
          <Pressable onPress={() => router.back()} style={styles.retry}>
            <Text style={{ color: text, fontWeight: '700' }}>Go back</Text>
          </Pressable>
        </View>
      ) : profileError && !creator ? (
        <FailureState error={profileError} title="Couldn’t load creator" onRetry={() => { if(usernameParam) void loadProfile(usernameParam); }} fill />
      ) : creator ? (
        <>
        {profileError ? <FailureState error={profileError} variant="inline" onRetry={()=>{if(usernameParam)void loadProfile(usernameParam);}} /> : null}
        <CreatorProfile
          creator={creator}
          collections={collections}
          products={products}
          isLight={isLight}
          isSelf={isSelf}
          followPending={followPending}
          activeTab={activeTab}
          collectionsLoading={collectionsLoading}
          collectionsLoadingMore={collectionsLoadingMore}
          collectionsError={collectionsError}
          productsLoading={productsLoading}
          productsLoadingMore={productsLoadingMore}
          productsError={productsError}
          onFollowPress={() => void onFollowPress()}
          onSharePress={() => void onSharePress()}
          onTabChange={setActiveTab}
          onPressCollection={onPressCollection}
          onPressProduct={onPressProduct}
          onAddToCart={onAddToCart}
          onEndReached={onEndReached}
          onRetry={onRetry}
        />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 8,
  },
  stateTitle: { fontSize: 18, fontWeight: '800' },
  stateBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  retry: { marginTop: 12, padding: 12 },
});
