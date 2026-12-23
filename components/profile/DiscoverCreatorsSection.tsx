import { FailureState } from '@/components/status/FailureState';
import { DiscoverCreatorSuggestionCardSkeleton } from '@/components/creator/DiscoverCreatorSuggestionCardSkeleton';
import { useRouter, type Href } from 'expo-router';
import React, { useCallback } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { DiscoverCreatorSuggestionCard } from '@/components/creator/DiscoverCreatorSuggestionCard';
import { ContentRail } from '@/components/ui/ContentRail';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { useFollowStore } from '@/src/services/creatorFollowOrchestration';
import { rememberRail } from '@/src/services/discoverCreatorsLoad';
import { useThemeMode } from '@/contexts/ThemeContext';
import { DISCOVER_CREATORS_COPY, type DiscoverCreatorSuggestion } from '@/src/ui/discoverCreators';
import { creatorProfileHref } from '@/src/ui/feedCreatorIdentity';
import { SEARCH_DISCOVER_COPY } from '@/src/ui/searchDiscoverUx';

type Props = {
  items: DiscoverCreatorSuggestion[];
  loading: boolean;
  explore?: boolean;
  error?: string | null;
  onRetry?: () => void;
};

import { exploreLayout } from '@/src/ui/exploreLayout';

/**
 * Presentational Discover Creators rail. Load state lives on the profile screen
 * so Collection/Saved (or Collections/Products) remounts do not refetch.
 */
export function DiscoverCreatorsSection({ items, loading, error, onRetry, explore = false }: Props) {
  const { tokens } = useThemeMode();
  const router = useRouter();
  const follows = useFollowStore();
  const {width, fontScale} = useWindowDimensions();
  const cardWidth = explore ? exploreLayout(width, fontScale).creator : 132;

  const onPressCreator = useCallback(
    (username: string) => {
      router.push(creatorProfileHref(username) as Href);
    },
    [router],
  );

  const onSeeMore = useCallback(() => {
    rememberRail(follows, items);
    router.push('/profile/discover-creators' as Href);
  }, [router, follows, items]);

  if (!loading && !error && items.length === 0) return null;

  return (
    <View style={{ gap: tokens.space.actionHeadingGap }}>
      <View style={{ paddingHorizontal: explore ? 0 : tokens.space.screenGutter }}>
        <SectionHeader
          title={explore ? SEARCH_DISCOVER_COPY.creators : DISCOVER_CREATORS_COPY.title}
          titleRole="sectionTitle"
          actionLabel={DISCOVER_CREATORS_COPY.seeMore}
          onActionPress={onSeeMore}
        />
      </View>
      {error && <View style={{paddingHorizontal: explore ? 0 : tokens.space.screenGutter}}>
        <FailureState variant="inline" title="Creator suggestions unavailable" error={error} onRetry={onRetry} />
      </View>}
      {loading && !items.length ? (
        <View accessible accessibilityLabel="Loading creator suggestions" accessibilityState={{busy:true}}
          style={{flexDirection:'row', overflow:'hidden', paddingHorizontal: tokens.space.screenGutter, gap:tokens.space.railGap}}>
          {[0,1,2].map(i => <DiscoverCreatorSuggestionCardSkeleton key={i} variant="compact" />)}
        </View>
      ) : items.length ? (
        <ContentRail
          gutter={tokens.space.screenGutter}
          itemPitch={cardWidth + tokens.space.railGap}
          itemGap={tokens.space.railGap}
        >
          {items.map((suggestion) => (
            <DiscoverCreatorSuggestionCard
              key={suggestion.creator.userId}
              suggestion={suggestion}
              variant="compact"
              exploreWidth={explore ? cardWidth : undefined}
              onPressCreator={onPressCreator}
            />
          ))}
        </ContentRail>
      ) : null}
    </View>
  );
}
