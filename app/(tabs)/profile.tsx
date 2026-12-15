import { NotificationBell } from '@/components/chrome/NotificationBell';
import {useFailureNotice} from '@/src/ui/useFailureNotice';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { TopBar } from '@/components/chrome/TopBar';
import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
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
import { followCreator, saveCollection } from '@/src/services/engagementApi';
import { loadSavedCollections } from '@/src/services/personalProfileContent';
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
import { maybePromptForPush } from '@/src/notifications/permissionPrompt';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CreatorViewModel } from '@/src/types/creator';

export default function ProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    intent?: string | string[];
    catalogProductId?: string | string[];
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

  const [creator, setCreator] = useState<CreatorViewModel | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const {clearFailure,notice:failureNotice}=useFailureNotice(user?.id);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [collections, setCollections] = useState<CollectionViewModel[]>([]);
  const [collectionsCursor,setCollectionsCursor] = useState<string|null>(null);
  const [collectionsLoading, setCollectionsLoading] = useState(false);

  const [saved, setSaved] = useState<CollectionViewModel[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);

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
    if (resume?.intent === 'FIND_LINK' || resume?.intent === 'FIND_PHOTO' || resume?.intent === 'FIND_CAMERA') {
      if (!passwordRecoveryPending) {
        router.replace({ pathname: '/(tabs)/find/capture', params: { start: resume.intent === 'FIND_CAMERA' ? 'camera' : resume.intent === 'FIND_PHOTO' ? 'photo' : 'link' } });
      }
      return;
    }
    const cartIntent = parseAddToCartIntent(params);
    if (cartIntent) {
      const consumeKey = `${cartIntent.intent}:${cartIntent.catalogProductId}`;
      if (consumedAuthIntentRef.current === consumeKey) return;
      consumedAuthIntentRef.current = consumeKey;
      void requestAddToCart(cartIntent.catalogProductId, cartIntent.collectionId ? { surface: 'COLLECTION', collectionId: cartIntent.collectionId } : undefined).catch((e) => {
        if (__DEV__) {
          console.warn('[profile] add-to-cart intent failed', e);
        }
      });
      router.replace('/(tabs)/profile');
      return;
    }

    const followIntent = parseFollowCreatorIntent(params);
    if (followIntent) {
      const consumeKey = `${followIntent.intent}:${followIntent.creatorId}`;
      if (consumedAuthIntentRef.current === consumeKey) return;
      consumedAuthIntentRef.current = consumeKey;
      void followCreator(followIntent.creatorId)
        .then(() => void maybePromptForPush('first_follow'))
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
    if (saveIntent) {
      const consumeKey = `${saveIntent.intent}:${saveIntent.collectionId}`;
      if (consumedAuthIntentRef.current === consumeKey) return;
      consumedAuthIntentRef.current = consumeKey;
      void saveCollection(saveIntent.collectionId)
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
    params.intent,
    passwordRecoveryPending,
    params.catalogProductId,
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

  const loadSaved = useCallback(async () => {
    const gen = loadGen.current;
    setSavedLoading(true);
    try {
      const page = await loadSavedCollections();
      if (gen !== loadGen.current) return;
      setSaved(page.items);
    } catch {
      // Keep the last loaded grid when a background refresh fails.
    } finally {
      if (gen === loadGen.current) setSavedLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (profileOwner.current !== (user?.id ?? null)) {
      profileOwner.current = user?.id ?? null;
      setCreator(null);
      setCollections([]);
      setSaved([]);
    }
    if (!user || loading || !emailVerified || passwordRecoveryPending) {
      setCreator(null);
      setCollections([]);
      setSaved([]);
      return () => { ++loadGen.current; };
    }
    const request = loadProfile();
    const gen = loadGen.current;
    void request.then(me => {
      if (!me || gen !== loadGen.current) return;
      void loadCollections(me.userId);
      void loadSaved();
    });
    return () => { ++loadGen.current; };
  }, [user, loading, emailVerified, passwordRecoveryPending, loadProfile, loadCollections, loadSaved]));

  const onPressCollection = useCallback(
    (collection: CollectionViewModel, source: 'collections' | 'saved') => {
      router.push(collectionTilePressPath(collection.collectionId, source==='saved'?{collections:saved,source:{kind:'saved'},nextCursor:'',ownerId:user?.id}:{collections,source:{kind:'creator',creatorId:creator?.userId??collection.creator.id},nextCursor:collectionsCursor}) as Href);
    },
    [router, saved, user?.id, collections, collectionsCursor, creator?.userId],
  );

  const onSharePress = useCallback(async () => {
    if (!creator) return;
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
  }, [creator]);

  const bg = [...pageCanvasGradient(tokens), tokens.color.canvas] as const;
  const text = tokens.color.text;

  if (loading) {
    return (
      <View style={{ flex: 1 }}>
        <TopBar mode="page" title="Profile" showBag={false} />
        <View style={[styles.screen, styles.centered]}>
          <ActivityIndicator size="large" color={tokens.color.accent} />
        </View>
      </View>
    );
  }

  if (!user || !emailVerified) return <AccountEntry params={params} />;

  return (
    <View style={styles.screen}>
      <LinearGradient colors={[...bg]} style={StyleSheet.absoluteFill} />
      <TopBar
        mode="page"
        title={creator ? `@${creator.username}` : 'Profile'}
        showBag={false}
        trailing={
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <Pressable
              onPress={() => router.push(notifications.enabled ? NOTIFICATIONS_HREF : '/settings')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={NOTIFICATIONS_COPY.bellLabel(notifications.unread)}
              style={styles.menuBtn}
            >
              <NotificationBell unread={notifications.unread.unread} />
            </Pressable>
            <Pressable
              onPress={() => router.push('/settings')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Open Settings and Analytics"
              style={styles.menuBtn}
            >
              <Ionicons name="settings-outline" size={22} color={text} />
            </Pressable>
          </View>
        }
      />

      {failureNotice}
      {profileError && creator ? <FailureState error={profileError} variant="inline" onRetry={()=>void loadProfile()} /> : null}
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
          creator={creator}
          collections={collections}
          saved={saved}
          collectionsLoading={collectionsLoading}
          savedLoading={savedLoading}
          onEditPress={() => {clearFailure();router.push('/settings/edit-profile');}}
          onSharePress={() => void onSharePress()}
          onPressCollection={onPressCollection}
          onPressStat={(id) => router.push(`/profile/${id}` as Href)}
          onCreateCollection={() => router.push(
            creator.creatorStatus === 'ACTIVE' ? '/(tabs)/create' : '/settings/creator-onboarding'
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
    paddingHorizontal: 28,
    gap: 8,
  },
  stateTitle: { fontSize: 18, fontWeight: '800' },
  stateBody: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  retry: { marginTop: 12, padding: 12 },
  menuBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
