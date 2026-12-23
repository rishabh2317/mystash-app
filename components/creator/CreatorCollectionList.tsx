import { METRICS } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import React from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '@/components/ui/Text';
import type { CollectionViewModel } from '@/src/types/collection';
import { CollectionTile } from '@/components/collection/CollectionTile';
import {
  PROFILE_VIDEO_GRID_COLUMNS,
  PROFILE_VIDEO_GRID_GAP,
  PROFILE_VIDEO_GRID_GUTTER,
  profileGridCellWidth,
} from '@/src/ui/personalProfile';

type Props = {
  collections: CollectionViewModel[];
  isLight: boolean;
  loading?: boolean;
  loadingMore?: boolean;
  error?: string | null;
  emptyMessage?: string;
  onPressCollection: (collection: CollectionViewModel) => void;
  onEndReached?: () => void;
  onRetry?: () => void;
  ListHeaderComponent?: React.ReactElement | null;
};

export function CreatorCollectionList({
  collections,
  isLight,
  loading,
  loadingMore,
  error,
  emptyMessage = 'No collections yet',
  onPressCollection,
  onEndReached,
  onRetry,
  ListHeaderComponent,
}: Props) {
  const { color: { text } } = useThemeTokens();
  const { width: screenWidth } = useWindowDimensions();
  const cellWidth = profileGridCellWidth(
    screenWidth,
    PROFILE_VIDEO_GRID_GUTTER,
    PROFILE_VIDEO_GRID_GAP,
    PROFILE_VIDEO_GRID_COLUMNS,
  );

  if (loading && collections.length === 0) {
    return (
      <View style={styles.centered}>
        {ListHeaderComponent}
        <ActivityIndicator style={{ marginTop: METRICS.space.lg }} color={text} />
      </View>
    );
  }

  if (error && collections.length === 0) {
    return (
      <View style={styles.centered}>
        {ListHeaderComponent}
        <FailureState error={error} onRetry={onRetry} />
      </View>
    );
  }

  return (
    <FlatList
      data={collections}
      keyExtractor={(item) => item.collectionId}
      numColumns={PROFILE_VIDEO_GRID_COLUMNS}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.content}
      ListHeaderComponent={<>{ListHeaderComponent}{error ? <FailureState error={error} variant="inline" onRetry={onRetry} /> : null}</>}
      ListEmptyComponent={
        <EmptyState title={emptyMessage} />
      }
      ListFooterComponent={
        loadingMore ? <ActivityIndicator style={{ marginVertical: METRICS.space.md }} color={text} /> : null
      }
      renderItem={({ item }) => (
        <View style={{ width: cellWidth }}>
          <CollectionTile collection={item} isLight={isLight} onPress={onPressCollection} />
        </View>
      )}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.4}
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: PROFILE_VIDEO_GRID_GUTTER,
    paddingBottom: METRICS.space.listEnd,
  },
  row: {
    gap: PROFILE_VIDEO_GRID_GAP,
    marginBottom: PROFILE_VIDEO_GRID_GAP,
  },
  centered: {
    flex: 1,
    paddingHorizontal: METRICS.space.panelInset,
  },
  message: {
    textAlign: 'center',
    fontSize: METRICS.fontSize.supporting,
    marginTop: METRICS.space.sm,
  },
  retry: {
    alignSelf: 'center',
    marginTop: METRICS.space.sm,
    paddingHorizontal: METRICS.space.md,
    paddingVertical: METRICS.space.controlInset,
  },
});
