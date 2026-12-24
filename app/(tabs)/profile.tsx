import { AccountSkeleton } from '@/components/status/AccountSkeleton';
import { ICON } from '@/src/theme/controls';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';
import { ACCOUNT_CONTROL_SIZE, AccountToolbar, accountGlassControl } from '@/components/profile/AccountHeader';
import { METRICS, FIND_HEADER } from '@/src/theme/tokens';
import { NotificationBell } from '@/components/chrome/NotificationBell';
import {useFailureNotice} from '@/src/ui/useFailureNotice';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { TopBar } from '@/components/chrome/TopBar';
import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { profileAccess } from '@/src/ui/profileAccess';
import { PersonalProfile } from '@/components/profile/PersonalProfile';
import { AccountEntry } from '@/components/profile/AccountEntry';
import { ProfileHeaderSkeleton } from '@/components/profile/ProfileHeaderSkeleton';
import { SkeletonGrid } from '@/components/status/SkeletonStack';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import {
  parseAddToCartIntent,
  parseAuthIntent,
  parseFollowCreatorIntent,
  parseSaveCollectionIntent,
} from '@/src/navigation/authIntent';
import { useUnreadNotifications } from '@/src/hooks/useUnreadNotifications';
import { NOTIFICATIONS_HREF } from '@/src/notifications/linking';
import { requestAddToCart } from '@/src/services/cartBoundary';
import { NOTIFICATIONS_COPY } from '@/src/ui/notificationsInbox';
import { listCreatorCollections } from '@/src/services/collectionApi';
import { useCollectionEngagement } from '@/src/services/collectionEngagement';
import { useSavedCollections } from '@/src/services/personalProfileContent';
import { shareCreatorProfile } from '@/src/services/shareLinks';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import {
  PROFILE_VIDEO_GRID_ASPECT,
  PROFILE_VIDEO_GRID_COLUMNS,
  PROFILE_VIDEO_GRID_GAP,
} from '@/src/ui/personalProfile';
import { reconcilePublicCollectionCount } from '@/src/ui/publicCreatorProfile';
import { pageCanvasGradient } from '@/src/theme/tokens';
import { ensureMe } from '@/src/services/userApi';
import { useFollowStore } from '@/src/services/creatorFollowOrchestration';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CreatorViewModel } from '@/src/types/creator';

export default function ProfileScreen() {
  const focused = useIsFocused();
  const router = useRouter();
  const params = useLocalSearchParams<{
    intent?: string | string[];
    catalogProductId?: string | string[];
    collectionProductTagId?: string | string[];
    videoProductId?: string | string[];
    creatorId?: string | string[];
    username?: string | string[];
    collectionId?: string | string[];
  }>();
  const { tokens } = useThemeMode();
  const {
    user,
    loading,
    emailVerified,
    passwordRecoveryPending,
  } = useAuth();
  const notifications = useUnreadNotifications();
  const consumedAuthIntentRef = useRef<string | null>(null);

  const [profile, setCreator] = useState<CreatorViewModel | null>(null);
  const creator = profile?.userId === user?.id ? profile : null;
  const access = profileAccess(creator?.creatorStatus);
  const [profileLoading, setProfileLoading] = useState(false);
  const {clearFailure,notice:failureNotice}=useFailureNotice(user?.id);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [collections, setCollections] = useState<CollectionViewModel[]>([]);
  const [collectionsCursor,setCollectionsCursor] = useState<string|null>(null);
  const [collectionsLoading, setCollectionsLoading] = useState(false);

  const {saves} = useCollectionEngagement();
  const {items:saved, loading:savedLoading, loadMore, error:savedError, retry} =
    useSavedCollections(!loading && emailVerified && !passwordRecoveryPending);

  const follows = useFollowStore();
  const loadGen = useRef(0);
  const profileOwner = useRef<string | null>(null);

  // Redirect only a sign-in completed on Profile. Opening Profile with an existing session stays here.
  const awaitingProfileLogin = useRef(false);
  useFocusEffect(useCallback(() => {
    if (loading) return;
    if (!user || !emailVerified) {
      awaitingProfileLogin.current = true;
    } else if (awaitingProfileLogin.current) {
      awaitingProfileLogin.current = false;
      if (!passwordRecoveryPending && !parseAuthIntent(params)) router.replace('/(tabs)/find');
    }
  }, [loading, user, emailVerified, passwordRecoveryPending, params, router]));
  useFocusEffect(useCallback(() => () => { awaitingProfileLogin.current = false; }, []));

  // OD-12: resume ADD_TO_CART / FOLLOW_CREATOR / SAVE_COLLECTION after successful auth.
  useEffect(() => {
    if (!loading && user && passwordRecoveryPending) {
      router.replace('/auth/reset-password' as Href);
    }
  }, [loading, user, passwordRecoveryPending, router]);

  useEffect(() => {
    if (!user || loading) return;

    const resume = parseAuthIntent(params);
    if (!resume) consumedAuthIntentRef.current = null;
    if (resume?.intent === 'FIND_LINK' || resume?.intent === 'FIND_PHOTO' || resume?.intent === 'FIND_CAMERA') {
      if (!passwordRecoveryPending) {
        router.replace({ pathname: '/(tabs)/find/capture', params: { start: resume.intent === 'FIND_CAMERA' ? 'camera' : resume.intent === 'FIND_PHOTO' ? 'photo' : 'link' } });
      }
      return;
    }
    const cartIntent = parseAddToCartIntent(params);
    if (cartIntent) {
      if (!emailVerified || passwordRecoveryPending) return;
      const consumeKey = JSON.stringify([user.id, cartIntent]);
      if (consumedAuthIntentRef.current === consumeKey) return;
      consumedAuthIntentRef.current = consumeKey;
      void requestAddToCart(cartIntent.catalogProductId, cartIntent.collectionId ? {
        surface: 'COLLECTION', collectionId: cartIntent.collectionId,
        collectionProductTagId: cartIntent.collectionProductTagId, videoProductId: cartIntent.videoProductId,
      } : undefined).catch((e) => {
        if (__DEV__) {
          console.warn('[profile] add-to-cart intent failed', e);
        }
      });
      router.replace('/(tabs)/profile');
      return;
    }

    if (!emailVerified || passwordRecoveryPending) return;
    const followIntent = parseFollowCreatorIntent(params);
    if (followIntent && follows) {
      const consumeKey = `${user.id}:${followIntent.intent}:${followIntent.creatorId}`;
      if (consumedAuthIntentRef.current === consumeKey) return;
      consumedAuthIntentRef.current = consumeKey;
      void follows.set(followIntent.creatorId, true)
        .catch((e) => {
          if (__DEV__) {
            console.warn('[profile] follow intent failed', e);
          }
        })
        .finally(() => {
          if (followIntent.username) {
            router.replace(`/creator/${encodeURIComponent(followIntent.username)}` as Href);
          } else {
            router.replace('/(tabs)/profile');
          }
        });
      return;
    }

    const saveIntent = parseSaveCollectionIntent(params);
    if (saveIntent && saves) {
      const consumeKey = `${user.id}:${saveIntent.intent}:${saveIntent.collectionId}`;
      if (consumedAuthIntentRef.current === consumeKey) return;
      consumedAuthIntentRef.current = consumeKey;
      void saves.set(saveIntent.collectionId, true)
        .catch((e) => {
          if (__DEV__) {
            console.warn('[profile] save intent failed', e);
          }
        })
        .finally(() => {
          router.replace(`/collection/${saveIntent.collectionId}` as Href);
        });
    }
  }, [
    user,
    loading,
    emailVerified,
    follows,
    saves,
    params.intent,
    passwordRecoveryPending,
    params.catalogProductId,
    params.collectionProductTagId,
    params.videoProductId,
    params.creatorId,
    params.username,
    params.collectionId,
    router,
  ]);

  const loadProfile = useCallback(async () => {
    const gen = ++loadGen.current;
    setProfileLoading(true);
    setProfileError(null);
    try {
      const me = await ensureMe();
      if (gen !== loadGen.current) return;
      setCreator(me);
      setProfileLoading(false);
      return me;
    } catch (e) {
      if (gen !== loadGen.current) return;
      setProfileLoading(false);
      setProfileError(apiFailureMessage(e));
    }
  }, []);

  const loadCollections = useCallback(async (creatorId: string) => {
    const gen = loadGen.current;
    setCollectionsLoading(true);
    try {
      const page = await listCreatorCollections(creatorId, { limit: 20 });
      if (gen !== loadGen.current) return;
      setCollections(page.collections);
      setCollectionsCursor(page.nextCursor);
      setCreator((current) =>
        current
          ? {
              ...current,
              collectionCount: reconcilePublicCollectionCount(
                current.collectionCount,
                page.collections.length,
              ),
            }
          : current,
      );
    } catch {
      // Keep the last loaded grid when a background refresh fails.
    } finally {
      if (gen === loadGen.current) setCollectionsLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const request = loadProfile();
    const gen = loadGen.current;
    const me = await request;
    if (!me || gen !== loadGen.current || me.userId !== user?.id) return;
    if (profileAccess(me.creatorStatus).creator) {
      void loadCollections(me.userId);
    } else {
      setCollections([]);
      setCollectionsCursor(null);
      setCollectionsLoading(false);
    }
  }, [user?.id, loadProfile, loadCollections]);

  useFocusEffect(useCallback(() => {
    if (profileOwner.current !== (user?.id ?? null)) {
      profileOwner.current = user?.id ?? null;
      setCreator(null);
      setCollections([]);
    }
    if (!user || loading || !emailVerified || passwordRecoveryPending) {
      setCreator(null);
      setCollections([]);
      return () => { ++loadGen.current; };
    }
    void refreshProfile();
    return () => { ++loadGen.current; };
  }, [user, loading, emailVerified, passwordRecoveryPending, refreshProfile]));

  const onPressCollection = useCallback(
    (collection: CollectionViewModel, source: 'collections' | 'saved') => {
      router.push(collectionTilePressPath(collection.collectionId, source==='saved'?{collections:saved,source:{kind:'saved'},nextCursor:'',ownerId:user?.id}:{collections,source:{kind:'creator',creatorId:creator?.userId??collection.creator.id},nextCursor:collectionsCursor}) as Href);
    },
    [router, saved, user?.id, collections, collectionsCursor, creator?.userId],
  );

  const onSharePress = useCallback(async () => {
    if (!creator || !access.creator) return;
    try {
      await shareCreatorProfile({
        username: creator.username,
        displayName: creator.displayName,
        creatorId: creator.userId,
        surface: 'personal_profile',
      });
    } catch (e) {
      Alert.alert('Share', apiFailureMessage(e));
    }
  }, [creator, access.creator]);

  const bg = [...pageCanvasGradient(tokens), tokens.color.canvas] as const;
  const text = tokens.color.text;

  if (loading) {
    return (
      <View style={{ flex: 1 }}>
        <TopBar mode="page" title="Profile" showBag={false} />
        <AccountSkeleton label="Loading profile" />
      </View>
    );
  }

  if (!user || !emailVerified) return <AccountEntry params={params} />;

  const account = Boolean(creator && !access.creator);
  const menuStyle = account ? [accountGlassControl, { borderRadius: tokens.radius.md }] : styles.menuBtn;
  const controls = (
    <View style={{ flexDirection: 'row', gap: account ? tokens.space.sm : tokens.space.xs }}>
      <Pressable
        onPress={() => router.push(notifications.enabled ? NOTIFICATIONS_HREF : '/settings')}
        hitSlop={hitSlopToMinTarget(account ? ACCOUNT_CONTROL_SIZE : 40)}
        accessibilityRole="button"
        accessibilityLabel={NOTIFICATIONS_COPY.bellLabel(notifications.unread)}
        style={menuStyle}
      >
        <NotificationBell unread={notifications.unread.unread} color={account ? FIND_HEADER.text : undefined} dotColor={account ? FIND_HEADER.unread : undefined} />
      </Pressable>
      <Pressable
        onPress={() => router.push('/settings')}
        hitSlop={hitSlopToMinTarget(account ? ACCOUNT_CONTROL_SIZE : 40)}
        accessibilityRole="button"
        accessibilityLabel="Open Settings and Analytics"
        style={menuStyle}
      >
        <Ionicons name="settings-outline" size={ICON.toolbar} color={account ? FIND_HEADER.text : text} />
      </Pressable>
    </View>
  );

  return (
    <View style={styles.screen}>
      <LinearGradient colors={[...bg]} style={StyleSheet.absoluteFill} />
      {account && focused && <StatusBar style="light" />}
      {account ? <AccountToolbar>{controls}</AccountToolbar> : (
        <TopBar mode="page" title={creator ? `@${creator.username}` : 'Profile'} showBag={false} trailing={controls} />
      )}

      {failureNotice}
      {profileError && creator ? <FailureState error={profileError} variant="inline" onRetry={()=>void refreshProfile()} /> : null}
      {profileLoading && !creator ? (
        <View style={{ paddingTop: tokens.space.md, gap: tokens.space.md }}>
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
        </View>
      ) : profileError && !creator ? (
        <FailureState error={profileError} title="Couldn’t load profile" onRetry={() => void loadProfile()} fill />
      ) : creator ? (
        <PersonalProfile
          key={creator.userId}
          creator={creator}
          collections={collections}
          saved={saved}
          collectionsLoading={collectionsLoading}
          savedLoading={savedLoading}
          onMoreSaved={loadMore}
          savedError={savedError}
          retrySaved={retry}
          onEditPress={() => {clearFailure();router.push('/settings/edit-profile');}}
          onSharePress={() => void onSharePress()}
          onPressCollection={onPressCollection}
          onPressStat={(id) => router.push(`/profile/${id}` as Href)}
          onCreateCollection={() => router.push(
            access.creator ? '/(tabs)/create' : '/settings/creator-onboarding'
          )}
          onExploreCreators={() => router.push('/(tabs)/search' as Href)}
        />
      ) : null}


    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: METRICS.space.emptyInset,
    gap: METRICS.space.xs,
  },
  stateTitle: { fontSize: METRICS.fontSize.detail, fontWeight: METRICS.fontWeight.extraBold },
  stateBody: { fontSize: METRICS.fontSize.supporting, textAlign: 'center', lineHeight: METRICS.lineHeight.supporting },
  retry: { marginTop: METRICS.space.sm, padding: METRICS.space.sm },
  menuBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
