import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { BUTTON, ICON } from '@/src/theme/controls';
import { EmptyState } from '@/components/status/EmptyState';
import { useFailureNotice } from '@/src/ui/useFailureNotice';
import { FailureState } from '@/components/status/FailureState';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { NotificationRow } from '@/components/status/NotificationRow';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  SectionList,
  useWindowDimensions,
  View,
} from 'react-native';

import { TopBar } from '@/components/chrome/TopBar';
import { NotificationRowSkeleton } from '@/components/status/NotificationRowSkeleton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useNotificationsContext } from '@/contexts/NotificationsContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { NOTIFICATIONS_HREF, notificationDestination } from '@/src/notifications/linking';
import {
  listNotifications,
  markNotificationsRead,
  markNotificationsSeen,
  recordNotificationOpened,
  type NotificationItem,
} from '@/src/services/notificationsApi';
import { typeStyle } from '@/src/theme/typography';
import { resolveListLoadState } from '@/src/ui/contentLoadState';
import {
  NOTIFICATIONS_COPY,
  NOTIFICATIONS_PAGE_SIZE,
  inboxLayout,
  applyReadAcknowledgement,
  mergeNotificationPages,
  refreshNotificationWindow,
  sectionNotifications,
} from '@/src/ui/notificationsInbox';

type LoadState = 'idle' | 'loading' | 'refreshing' | 'more' | 'error';

export default function NotificationsScreen() {
  const {user} = useAuth();
  return <AccountInbox key={user?.id ?? 'guest'} />;
}

function AccountInbox() {
  const router = useRouter();
  const focused = useIsFocused();
  const { target, tap } = useLocalSearchParams<{ target?: string; tap?: string }>();
  const handledTap = useRef<string | null>(null);
  useFocusEffect(useCallback(() => {
    if (!tap || handledTap.current === tap) return;
    handledTap.current = tap;
    const destination = notificationDestination(target);
    router.setParams({ target: '', tap: '' });
    if (destination !== NOTIFICATIONS_HREF) router.push(destination as Href);
  }, [router, target, tap]));
  const { tokens } = useThemeMode();
  const { width, fontScale } = useWindowDimensions();
  const { stackTime, stackAction } = inboxLayout(width, fontScale);
  const insets = useSafeAreaInsets();
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const { space } = tokens;
  const { user, loading: authLoading } = useAuth();
  const { enabled, refreshUnread } = useNotificationsContext();
  const {showFailure,notice:failureNotice}=useFailureNotice(user?.id);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [headCursor, setHeadCursor] = useState<string | null>(null);
  const [moreError,setMoreError]=useState<unknown>(null);
  const [loadError,setLoadError]=useState<unknown>(null);
  const [state, setState] = useState<LoadState>('loading');
  const currentRows = useRef(items);
  currentRows.current = items;
  const generation = useRef(0);
  const paging = useRef<string | null>(null);
  const tail = useRef<string | null>(null);
  const expanded = useRef(false);
  const markBusy = useRef(false);
  const opening = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  const userId = user?.id ?? null;

  const loadFirst = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      if (!enabled || !userId) return;
      const gen = ++generation.current;
      paging.current = null;
      setState(mode);setLoadError(null);setMoreError(null);
      try {
        const page = await listNotifications({ limit: NOTIFICATIONS_PAGE_SIZE, owner:userId });
        if (gen !== generation.current) return;
        const window = refreshNotificationWindow(currentRows.current, page.items,
          mode === 'refreshing' && expanded.current && page.nextCursor !== null);
        setItems(window.rows);
        if (!window.preserved) {
          expanded.current = false;
          tail.current = page.nextCursor;
          setNextCursor(page.nextCursor);
        }
        setHeadCursor(page.headCursor);
        setState('idle');
        if (page.headCursor && page.items.some((i) => !i.seen)) {
          void markNotificationsSeen(page.headCursor, userId).catch(() => undefined);
        }
      } catch (error) {
        if (gen === generation.current) {setLoadError(error);setState('error');}
      }
    },
    [enabled, userId],
  );

  useEffect(() => {
    setItems([]);
    setNextCursor(null);
    setHeadCursor(null);
    void loadFirst('loading');
  }, [loadFirst]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || nextCursor !== tail.current || paging.current || state !== 'idle') return;
    paging.current = nextCursor;
    const gen = generation.current;
    setState('more');setMoreError(null);
    try {
      const page = await listNotifications({ cursor: nextCursor, limit: NOTIFICATIONS_PAGE_SIZE, owner:userId });
      if (gen !== generation.current) return;
      setItems((prev) => mergeNotificationPages(prev, page.items));
      tail.current = page.nextCursor;
      expanded.current = true;
      setNextCursor(page.nextCursor);
      setState('idle');
    } catch (error) {
      if (gen === generation.current) {setMoreError(error);setState('idle');}
    } finally {
      if (gen === generation.current) paging.current = null;
    }
  }, [nextCursor, state, userId]);

  const onOpen = useCallback(
    (item: NotificationItem) => {
      if (!userId || opening.current.has(item.id)) return;
      opening.current.add(item.id);
      void recordNotificationOpened(item.id, undefined, userId)
        .then(() => {
          if (mounted.current) setItems(previous => applyReadAcknowledgement(previous, item));
        })
        .catch(error => { if (mounted.current) showFailure(error); })
        .finally(() => {
          opening.current.delete(item.id);
          if (mounted.current) void refreshUnread();
        });
      const href = notificationDestination(item.deepLink);
      if (href !== NOTIFICATIONS_HREF) router.push(href as Href);
    },
    [refreshUnread, router, showFailure, userId],
  );

  const onMarkAllRead = useCallback(async () => {
    if (!headCursor || markBusy.current) return;
    const displayed = new Map(items.map(item => [item.id, item.updatedAt]));
    markBusy.current = true;
    try {
      await markNotificationsRead({ all: true, before: headCursor }, userId);
      if (mounted.current) setItems(previous => previous.map(item =>
        displayed.get(item.id) === item.updatedAt ? { ...item, read: true, seen: true } : item));
    } catch (error) {
      if (mounted.current) showFailure(error);
    } finally {
      markBusy.current = false;
      if (mounted.current) {
        void loadFirst('refreshing');
        void refreshUnread();
      }
    }
  }, [headCursor, items, loadFirst, refreshUnread, showFailure, userId]);

  const hasUnread = items.some((i) => !i.read);
  const sections = sectionNotifications(items);
  const loadState = resolveListLoadState({
    itemCount: items.length,
    fetching: state === 'loading' || authLoading,
    fetchingMore: state === 'more',
    error: state === 'error',
  });

  const markAction = hasUnread ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={NOTIFICATIONS_COPY.markAllRead}
      onPress={() => void onMarkAllRead()}
      style={({ pressed }) => ({
        minHeight: BUTTON.touchTarget, justifyContent: 'center', alignSelf: 'flex-start',
        opacity: pressed ? tokens.motion.pressOpacity : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs,
        backgroundColor: accent.tint, paddingHorizontal: space.sm, paddingVertical: space.xs,
        borderRadius: tokens.radius.pill }}>
        <Ionicons name="checkmark-done-outline" size={ICON.inline} color={accent.ink} />
        <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.ink, flexShrink: 1 }]}>
          {NOTIFICATIONS_COPY.markAllRead}
        </Text>
      </View>
    </Pressable>
  ) : null;

  const renderBody = () => {
    if (!enabled) return <EmptyState fill icon="notifications-off-outline" title={NOTIFICATIONS_COPY.unavailable} />;
    if (!user && !authLoading) return <EmptyState fill icon="lock-closed-outline" title={NOTIFICATIONS_COPY.signIn} />;
    if (loadState === 'skeleton') {
      return (
        <View style={{ paddingHorizontal: space.screenGutter, paddingTop: space.xs }}>
          <SkeletonBlock width={84} height={tokens.lineHeight.section} style={{ marginBottom: space.headingGap }} />
          {Array.from({ length: 6 }, (_, i) => <NotificationRowSkeleton key={i} stackTime={stackTime} />)}
        </View>
      );
    }
    if (state === 'error' && items.length === 0) return <FailureState error={loadError} onRetry={()=>void loadFirst('loading')} fill />;

    return (
      <SectionList
        sections={sections}
        ListHeaderComponent={<>{failureNotice}{state==='error'?<FailureState error={loadError} variant="inline" onRetry={()=>void loadFirst('refreshing')}/>:null}</>}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{
          paddingHorizontal: space.screenGutter, paddingBottom: insets.bottom + space.lg, flexGrow: 1,
        }}
        refreshControl={
          <RefreshControl
            refreshing={state === 'refreshing'}
            onRefresh={() => void loadFirst('refreshing')}
            tintColor={tokens.color.primary}
          />
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {if (!moreError) void loadMore();}}
        renderSectionHeader={({ section }) => (
          <View style={{ paddingTop: section === sections[0] ? space.xs : space.sectionGap - space.listGap,
            paddingBottom: space.headingGap }}>
            <SectionHeader title={section.title} />
          </View>
        )}
        renderItem={({ item }) => <NotificationRow item={item} stackTime={stackTime} onPress={() => onOpen(item)} />}
        ListEmptyComponent={
          <EmptyState fill title={NOTIFICATIONS_COPY.emptyTitle} body={NOTIFICATIONS_COPY.emptyBody}
            artwork={<View style={{ padding: space.roomyCardPadding, borderRadius: tokens.radius.feature,
              backgroundColor: accent.tint }}>
              <Ionicons name="notifications-outline" size={ICON.empty} color={accent.ink} />
            </View>} />
        }
        ListFooterComponent={
          moreError ? <FailureState error={moreError} variant="inline" onRetry={()=>void loadMore()} /> : loadState === 'contentPaginating' ? (
            <View style={{ marginVertical: tokens.space.sm }}>
              <NotificationRowSkeleton stackTime={stackTime} />
              <NotificationRowSkeleton stackTime={stackTime} />
            </View>
          ) : null
        }
      />
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: tokens.color.canvas }}>
      {focused && <StatusBar style={tokens.mode === 'titanium' ? 'dark' : 'light'} />}
      <TopBar
        mode="page"
        titleContent={
          <View>
            <Text accessibilityRole="header" style={typeStyle(tokens, 'chromeTitle')}>{NOTIFICATIONS_COPY.title}</Text>
            {stackAction && markAction}
          </View>
        }
        showBack
        showBag={false}
        trailing={stackAction ? undefined : markAction}
      />
      {renderBody()}
    </View>
  );
}
