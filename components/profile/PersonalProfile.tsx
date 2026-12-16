import { EmptyState } from '@/components/status/EmptyState';
import { IllustratedEmptyState } from '@/components/status/IllustratedEmptyState';
import { EMPTY_STATES } from '@/src/ui/emptyStates';
import { ActionChoiceRow } from '@/components/ui/ActionChoiceRow';
import React, { useState } from 'react';
import { FlatList, LayoutAnimation, Platform, StyleSheet, UIManager, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { PublicCollectionTile } from '@/components/collection/PublicCollectionTile';
import { SkeletonGrid } from '@/components/status/SkeletonStack';
import { DiscoverCreatorsSection } from '@/components/profile/DiscoverCreatorsSection';
import { ProfileContentTabs } from '@/components/profile/ProfileContentTabs';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useDiscoverCreators } from '@/src/hooks/useDiscoverCreators';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CreatorViewModel } from '@/src/types/creator';
import { resolveListLoadState } from '@/src/ui/contentLoadState';
import {
  PERSONAL_PROFILE_COPY,
  PERSONAL_PROFILE_FLATLIST_KEYS,
  PERSONAL_PROFILE_TABS,
  PROFILE_VIDEO_GRID_ASPECT,
  PROFILE_VIDEO_GRID_COLUMNS,
  PROFILE_VIDEO_GRID_GAP,
  PROFILE_VIDEO_GRID_GUTTER,
  type PersonalProfileTab,
  profileGridCellWidth,
} from '@/src/ui/personalProfile';

import { PersonalCreateCollectionCard } from './PersonalCreateCollectionCard';
import { PersonalProfileHeader } from './PersonalProfileHeader';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = {
  creator: CreatorViewModel;
  collections: CollectionViewModel[];
  saved: CollectionViewModel[];
  collectionsLoading?: boolean;
  savedLoading?: boolean;
  onEditPress: () => void;
  onSharePress: () => void;
  onPressCollection: (collection: CollectionViewModel, source: 'collections' | 'saved') => void;
  onPressStat: (id: 'collections' | 'following' | 'followers') => void;
  onCreateCollection: () => void;
  onExploreCreators: () => void;
};

export function PersonalProfile({
  creator,
  collections,
  saved,
  collectionsLoading,
  savedLoading,
  onEditPress,
  onSharePress,
  onPressCollection,
  onPressStat,
  onCreateCollection,
  onExploreCreators,
}: Props) {
  const { tokens } = useThemeMode();
  const { width: screenWidth } = useWindowDimensions();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [activeTab, setActiveTab] = useState<PersonalProfileTab>(PERSONAL_PROFILE_TABS[0].id);
  const [discoverExpanded, setDiscoverExpanded] = useState(false);
  const reduceMotion = usePrefersReducedMotion();
  const discover = useDiscoverCreators({
    excludeUserId: creator.userId,
    excludeUsername: creator.username,
  });
  const chromeGutter = tokens.space.md;
  const cellWidth = profileGridCellWidth(
    screenWidth,
    PROFILE_VIDEO_GRID_GUTTER,
    PROFILE_VIDEO_GRID_GAP,
    PROFILE_VIDEO_GRID_COLUMNS,
  );
  const toggleDiscover = () => {
    if (!reduceMotion) LayoutAnimation.configureNext({
      duration: 220,
      create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      update: { type: LayoutAnimation.Types.easeInEaseOut },
      delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    });
    setDiscoverExpanded(value => !value);
  };

  const header = (
    <View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}
      style={{
        gap: tokens.space.sectionGap,
        paddingHorizontal: chromeGutter,
        paddingBottom: tokens.space.xs,
      }}
    >
      <PersonalProfileHeader
        creator={creator}
        onEditPress={onEditPress}
        onSharePress={onSharePress}
        discoverExpanded={discoverExpanded}
        onToggleDiscover={toggleDiscover}
        onPressStat={onPressStat}
      />
      <ActionChoiceRow appearance="tinted" title="Creator Studio" body="Create, edit and publish your collections." icon="sparkles-outline" onPress={onCreateCollection} />
      {discoverExpanded ? <DiscoverCreatorsSection items={discover.items} loading={discover.loading} /> : null}
      <ProfileContentTabs tabs={PERSONAL_PROFILE_TABS} active={activeTab} onChange={setActiveTab} />
    </View>
  );

  const contentStyle = [
    styles.content,
    { paddingHorizontal: PROFILE_VIDEO_GRID_GUTTER, paddingBottom: tokens.space.xxl },
  ];
  const rowStyle = [
    styles.row,
    { gap: PROFILE_VIDEO_GRID_GAP, marginBottom: PROFILE_VIDEO_GRID_GAP },
  ];

  const empty = (message: string) => (
    <EmptyState title={message} />
  );

  const items = activeTab === 'collections' ? collections : saved;
  const loading = activeTab === 'collections' ? collectionsLoading : savedLoading;
  const tabLoad = resolveListLoadState({
    itemCount: items.length,
    fetching: Boolean(loading),
  });

  if (tabLoad === 'skeleton') {
    return (
      <View style={styles.centered}>
        {header}
        <SkeletonGrid columns={PROFILE_VIDEO_GRID_COLUMNS} gap={PROFILE_VIDEO_GRID_GAP}>
          <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
          <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
          <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
          <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
          <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
          <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
        </SkeletonGrid>
      </View>
    );
  }

  return (
    <FlatList
      onLayout={event => setViewportHeight(event.nativeEvent.layout.height)}
      key={
        activeTab === 'collections'
          ? PERSONAL_PROFILE_FLATLIST_KEYS.collections
          : PERSONAL_PROFILE_FLATLIST_KEYS.saved
      }
      data={items}
      keyExtractor={(item) => item.collectionId}
      numColumns={PROFILE_VIDEO_GRID_COLUMNS}
      columnWrapperStyle={rowStyle}
      contentContainerStyle={contentStyle}
      ListHeaderComponent={header}
      ListEmptyComponent={activeTab==='collections'?<View style={{paddingHorizontal:chromeGutter,paddingTop:tokens.space.sm}}><IllustratedEmptyState {...EMPTY_STATES.collections} variant="card" availableHeight={viewportHeight && headerHeight ? Math.max(0, viewportHeight - headerHeight - tokens.space.sm) : undefined} onAction={onCreateCollection} onSecondaryAction={onExploreCreators}/></View>:empty(PERSONAL_PROFILE_COPY.emptySaved)}
      ListFooterComponent={
        activeTab === 'collections' && items.length > 0 ? (
          <View style={{ marginTop: tokens.space.md, paddingHorizontal: chromeGutter }}>
            <PersonalCreateCollectionCard onPress={onCreateCollection} />
          </View>
        ) : null
      }
      renderItem={({ item }) => (
        <View style={{ width: cellWidth }}>
          <PublicCollectionTile
            collection={item}
            aspectRatio={PROFILE_VIDEO_GRID_ASPECT}
            flush
            onPress={collection=>onPressCollection(collection,activeTab)}
          />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: {},
  row: {
    alignItems: 'flex-start',
  },
  centered: {
    flex: 1,
  },
});
