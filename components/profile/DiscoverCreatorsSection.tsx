import { useRouter, type Href } from 'expo-router';
import React, { useCallback } from 'react';
import { ActivityIndicator, StyleSheet, useWindowDimensions, View } from 'react-native';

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
};

import { exploreLayout } from '@/src/ui/exploreLayout';

const CARD_GAP = 10;

/**
 * Presentational Discover Creators rail. Load state lives on the profile screen
 * so Collection/Saved (or Collections/Products) remounts do not refetch.
 */
export function DiscoverCreatorsSection({ items, loading, explore = false }: Props) {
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

  if (!loading && items.length === 0) return null;

  return (
    <View style={[styles.wrap, { gap: tokens.space.sm }]}>
      <View style={{ paddingHorizontal: explore ? 0 : tokens.space.md }}>
        <SectionHeader
          title={explore ? SEARCH_DISCOVER_COPY.creators : DISCOVER_CREATORS_COPY.title}
          titleRole={explore ? 'sectionTitle' : 'tileTitle'}
          actionLabel={DISCOVER_CREATORS_COPY.seeMore}
          onActionPress={onSeeMore}
        />
      </View>
      {loading ? (
        <ActivityIndicator
          style={{ marginVertical: tokens.space.sm }}
          color={tokens.color.textMuted}
        />
      ) : (
        <ContentRail
          gutter={tokens.space.md}
          itemPitch={cardWidth + CARD_GAP}
          itemGap={CARD_GAP}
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
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 2,
  },
});
