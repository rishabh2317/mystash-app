import { METRICS } from '@/src/theme/tokens';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import React from 'react';
import { FlatList, useWindowDimensions, View } from 'react-native';

import { CollectionTile, type CollectionTileVariant } from '@/components/collection/CollectionTile';
import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { SkeletonGrid } from '@/components/status/SkeletonStack';
import { useThemeMode } from '@/contexts/ThemeContext';
import type { CollectionViewModel } from '@/src/types/collection';
import { resolveListLoadState } from '@/src/ui/contentLoadState';
import {
  PROFILE_VIDEO_GRID_COLUMNS,
  PROFILE_VIDEO_GRID_GAP,
  PROFILE_VIDEO_GRID_GUTTER,
  profileGridCellWidth,
} from '@/src/ui/personalProfile';

type Props = {
  items: CollectionViewModel[];
  loading?: boolean;
  error?: string | null;
  empty: string | React.ReactElement;
  variant: CollectionTileVariant;
  onPress: (collection: CollectionViewModel) => void;
  onEndReached?: () => void;
  loadingMore?: boolean;
  onRetry?: () => void;
};

export function PersonalCollectionList({
  items,
  loading,
  error,
  empty,
  variant,
  onPress,
  onEndReached,
  loadingMore,
  onRetry,
}: Props) {
  const { tokens } = useThemeMode();
  const { width: screenWidth } = useWindowDimensions();
  const cellWidth = profileGridCellWidth(
    screenWidth,
    PROFILE_VIDEO_GRID_GUTTER,
    PROFILE_VIDEO_GRID_GAP,
    PROFILE_VIDEO_GRID_COLUMNS,
  );
  const loadState = resolveListLoadState({
    itemCount: items.length,
    fetching: Boolean(loading),
    fetchingMore: loadingMore,
    error: Boolean(error),
  });

  if (loadState === 'skeleton') {
    return (
      <View>
        <SkeletonGrid columns={PROFILE_VIDEO_GRID_COLUMNS} gap={PROFILE_VIDEO_GRID_GAP}>
          <CollectionTileSkeleton variant={variant} />
          <CollectionTileSkeleton variant={variant} />
          <CollectionTileSkeleton variant={variant} />
          <CollectionTileSkeleton variant={variant} />
          <CollectionTileSkeleton variant={variant} />
          <CollectionTileSkeleton variant={variant} />
        </SkeletonGrid>
      </View>
    );
  }

  if (error && items.length === 0) return <FailureState error={error} onRetry={onRetry} fill />;

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.collectionId}
      numColumns={PROFILE_VIDEO_GRID_COLUMNS}
      columnWrapperStyle={{ gap: PROFILE_VIDEO_GRID_GAP, marginBottom: PROFILE_VIDEO_GRID_GAP }}
      contentContainerStyle={{
        paddingHorizontal: PROFILE_VIDEO_GRID_GUTTER,
        paddingBottom: tokens.space.xxl,
      }}
      ListHeaderComponent={error ? <FailureState error={error} variant="inline" onRetry={onRetry} /> : null}
      ListEmptyComponent={
        typeof empty === 'string' ? <EmptyState title={empty} /> : empty
      }
      ListFooterComponent={
        loadState === 'contentPaginating' ? (
          <View style={{ marginVertical: METRICS.space.md }}>
            <SkeletonGrid columns={PROFILE_VIDEO_GRID_COLUMNS} gap={PROFILE_VIDEO_GRID_GAP}>
              <CollectionTileSkeleton variant={variant} />
              <CollectionTileSkeleton variant={variant} />
              <CollectionTileSkeleton variant={variant} />
            </SkeletonGrid>
          </View>
        ) : null
      }
      renderItem={({ item }) => (
        <View style={{ width: cellWidth }}>
          <CollectionTile collection={item} variant={variant} onPress={onPress} />
        </View>
      )}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.4}
    />
  );
}
