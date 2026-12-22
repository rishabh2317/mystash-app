import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/chrome/TopBar';
import { DiscoverCreatorSuggestionCard } from '@/components/creator/DiscoverCreatorSuggestionCard';
import { CreatorCardSkeleton } from '@/components/creator/CreatorCardSkeleton';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import { useAuth } from '@/contexts/AuthContext';
import { useFollowStore } from '@/src/services/creatorFollowOrchestration';
import { loadFollowing } from '@/src/services/followingCreators';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { creatorProfileHref } from '@/src/ui/feedCreatorIdentity';
import type { FollowedCreator } from '@/src/ui/followingCreators';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

export default function PersonalFollowingScreen() {
  const tokens = useThemeTokens();
  const { user } = useAuth();
  return (
    <View style={{ flex: 1, backgroundColor: tokens.color.canvas }}>
      <TopBar mode="page" title={PERSONAL_PROFILE_COPY.followingLabel} showBack showBag={false} />
      {user ? <FollowingList key={user.id} owner={user.id} /> :
        <EmptyState fill icon="people-outline" title="Sign in to see who you follow" />}
    </View>
  );
}

function FollowingList({ owner }: { owner: string }) {
  const router = useRouter();
  const follows = useFollowStore();
  const tokens = useThemeTokens();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<FollowedCreator[] | null>(null);
  const [loading, setLoading] = useState<'refresh' | 'more' | null>('refresh');
  const [failure, setFailure] = useState<{error: unknown; more: boolean} | null>(null);
  const active = useRef<AbortController | null>(null);
  const next = useRef<string | null>(null);
  const loadedPages = useRef(1);

  const load = useCallback(async (more = false) => {
    if (more && (active.current || !next.current)) return;
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setFailure(null);
    setLoading(more ? 'more' : 'refresh');
    const timer = setTimeout(() => request.abort(), 15000);
    try {
      // Restore the loaded window on return so a profile visit doesn't reset scroll.
      const version = follows?.version ?? 0;
      let cursor = more ? next.current : null;
      let pages = 0;
      const creators: FollowedCreator[] = [];
      do {
        const page = await loadFollowing(owner, request.signal, cursor ?? undefined);
        if (active.current !== request) return;
        creators.push(...page.creators);
        pages++;
        cursor = page.next;
      } while (cursor && ((!more && pages < loadedPages.current) || !creators.length));
      follows?.seedActive(creators.map(row => row.userId), version);
      next.current = cursor;
      loadedPages.current = more ? loadedPages.current + pages : pages;
      setItems(previous => {
        const rows = more && previous ? [...previous, ...creators] : creators;
        return [...new Map(rows.map(row => [row.userId, row])).values()];
      });
    } catch (error) {
      if (active.current === request) setFailure({ error, more });
    } finally {
      clearTimeout(timer);
      if (active.current === request) {
        active.current = null;
        setLoading(null);
      }
    }
  }, [owner, follows]);

  useFocusEffect(useCallback(() => {
    void load();
    const unsubscribe = follows?.onMembershipChange(() => void load());
    return () => {
      unsubscribe?.();
      active.current?.abort();
      active.current = null;
    };
  }, [load, follows]));

  const openCreator = useCallback((handle: string) => {
    router.push(creatorProfileHref(handle) as Href);
  }, [router]);

  const padding = { paddingHorizontal: tokens.space.md, paddingTop: tokens.space.sm, gap: tokens.space.sm };
  if (!items && !failure) return <View style={padding}>
    <CreatorCardSkeleton /><CreatorCardSkeleton /><CreatorCardSkeleton />
  </View>;
  if (!items?.length && failure) return <FailureState fill error={failure.error} onRetry={() => void load()} />;

  return <FlatList
    data={items}
    keyExtractor={item => item.userId}
    contentContainerStyle={{ ...padding, flexGrow: 1, paddingBottom: insets.bottom + tokens.space.md }}
    refreshing={loading === 'refresh'}
    onRefresh={() => void load()}
    onEndReachedThreshold={0.4}
    onEndReached={() => { if (!failure) void load(true); }}
    renderItem={({item}) => <DiscoverCreatorSuggestionCard variant="following"
      suggestion={{ creator: item }}
      onPressCreator={openCreator} />}
    ListEmptyComponent={<EmptyState fill icon="people-outline" title={PERSONAL_PROFILE_COPY.emptyFollowing}
      body="Follow creators to find their collections here."
      action="Discover creators" onAction={() => router.push('/profile/discover-creators')} />}
    ListFooterComponent={failure ? <FailureState variant="inline" error={failure.error} onRetry={() => void load(failure.more)} />
      : loading === 'more' ? <ActivityIndicator accessibilityLabel="Loading more creators" /> : null}
  />;
}
