import { EmptyState } from '@/components/status/EmptyState';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { TopBar } from '@/components/chrome/TopBar';
import { DiscoverCreatorSuggestionCard } from '@/components/creator/DiscoverCreatorSuggestionCard';
import { DiscoverCreatorSuggestionCardSkeleton } from '@/components/creator/DiscoverCreatorSuggestionCardSkeleton';
import { SkeletonStack } from '@/components/status/SkeletonStack';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useFollowStore } from '@/src/services/creatorFollowOrchestration';
import { FailureState } from '@/components/status/FailureState';
import { mergeCreators } from '@/src/services/discoveryWindow';
import { subscribeFeedReload } from '@/src/services/feedRefresh';
import {
  loadDiscoverCreatorSuggestions,
  warmRail,
  type DiscoveryCursor,
} from '@/src/services/discoverCreatorsLoad';
import { pageCanvasGradient } from '@/src/theme/tokens';
import {
  DISCOVER_CREATORS_COPY,
  DISCOVER_CREATORS_PAGE_LIMIT,
  type DiscoverCreatorSuggestion,
} from '@/src/ui/discoverCreators';
import { creatorProfileHref } from '@/src/ui/feedCreatorIdentity';

export default function DiscoverCreatorsScreen() {
  const { user } = useAuth();
  return <CreatorList key={user?.id ?? 'guest'} />;
}

function CreatorList() {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const follows = useFollowStore();
  const [items, setItems] = useState<DiscoverCreatorSuggestion[]>(() => warmRail(follows));
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ error: unknown; more: boolean } | null>(null);
  const active = useRef<AbortController | null>(null);
  const next = useRef<DiscoveryCursor | null>(null);
  const seen = useRef(new Set<string>());
  const handles = useRef(new Set<string>());
  const load = useCallback(
    async (more = false) => {
      if (more && (active.current || !next.current)) return;
      active.current?.abort();
      const request = new AbortController();
      active.current = request;
      setFailure(null);
      setLoading(true);
      const timer = setTimeout(() => request.abort(), 15000);
      try {
        let cursor = more ? next.current : null;
        if (!more) {
          seen.current.clear();
          handles.current.clear();
          next.current = null;
        }
        let added = false;
        do {
          const page = await loadDiscoverCreatorSuggestions({
            follows,
            detail: true,
            cursor,
            seenHandles: handles.current,
            limit: DISCOVER_CREATORS_PAGE_LIMIT,
            signal: request.signal,
            progress: (rows) => {
              if (active.current === request && rows.length) setItems((old) => mergeCreators(old, rows));
            },
          });
          if (active.current !== request) return;
          if (cursor && page.next?.id === cursor.id && page.next.at === cursor.at)
            throw Error('Invalid discovery cursor');
          const fresh = page.items.filter((row) => !seen.current.has(row.creator.userId));
          for (const row of fresh) {
            seen.current.add(row.creator.userId);
            handles.current.add(row.creator.username.toLowerCase());
          }
          added = fresh.length > 0;
          if (added || !page.next) setItems((old) => (more ? mergeCreators(old, fresh) : fresh));
          next.current = cursor = page.next;
        } while (cursor && !added);
      } catch (error) {
        if (active.current === request) setFailure({ error, more });
      } finally {
        clearTimeout(timer);
        if (active.current === request) {
          active.current = null;
          setLoading(false);
        }
      }
    },
    [follows],
  );

  useEffect(() => {
    void load();
    const unsubscribe = subscribeFeedReload((reason) => {
      if (reason === 'visibility') {
        setItems([]);
        void load();
      }
    });
    return () => {
      unsubscribe();
      active.current?.abort();
      active.current = null;
    };
  }, [load]);
  const retry = failure ? (
    <FailureState variant="inline" error={failure.error} onRetry={() => void load(failure.more)} />
  ) : null;

  const onPressCreator = useCallback(
    (username: string) => {
      router.push(creatorProfileHref(username) as Href);
    },
    [router],
  );

  const bg = [...pageCanvasGradient(tokens), tokens.color.canvas] as const;

  return (
    <View style={styles.root}>
      <LinearGradient colors={[...bg]} style={StyleSheet.absoluteFill} />
      <TopBar mode="page" title={DISCOVER_CREATORS_COPY.title} showBack showBag={false} />

      {loading && !items.length ? (
        <SkeletonStack
          gap={tokens.space.sm}
          style={{
            paddingHorizontal: tokens.space.md,
            paddingTop: tokens.space.sm,
          }}
        >
          <DiscoverCreatorSuggestionCardSkeleton variant="detail" />
          <DiscoverCreatorSuggestionCardSkeleton variant="detail" />
          <DiscoverCreatorSuggestionCardSkeleton variant="detail" />
          <DiscoverCreatorSuggestionCardSkeleton variant="detail" />
        </SkeletonStack>
      ) : !items.length && retry ? (
        retry
      ) : items.length === 0 ? (
        <View style={styles.centered}>
          <EmptyState icon="people-outline" title="No creators to discover yet" />
        </View>
      ) : (
        <FlatList
          data={items}
          onEndReached={() => {
            if (!failure) void load(true);
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={retry}
          keyExtractor={(item) => item.creator.userId}
          contentContainerStyle={{
            paddingHorizontal: tokens.space.md,
            paddingTop: tokens.space.sm,
            paddingBottom: tokens.space.xxl,
            gap: tokens.space.sm,
          }}
          renderItem={({ item }) => (
            <DiscoverCreatorSuggestionCard
              suggestion={item}
              variant="detail"
              onPressCreator={onPressCreator}
            />
          )}
        />
      )}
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
  },
});
