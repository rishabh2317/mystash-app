import { METRICS } from '@/src/theme/tokens';
import { shopColumns } from '@/src/theme/responsive';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import React, { useState } from 'react';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';
import {
  FlatList,
  LayoutAnimation,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useProductBuyHandler } from '@/src/services/productActionOrchestration';
import type { AddToCartOutcome } from '@/src/services/productActionOrchestration';
import type { CreatorViewModel } from '@/src/types/creator';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import { PublicCollectionTile } from '@/components/collection/PublicCollectionTile';
import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { ProductCard } from '@/components/commerce';
import { ProductCardSkeleton } from '@/components/commerce/ProductCardSkeleton';
import { SkeletonGrid } from '@/components/status/SkeletonStack';
import { DiscoverCreatorsSection } from '@/components/profile/DiscoverCreatorsSection';
import { Text } from '@/components/ui/Text';
import {
  CreatorProfileHeader,
  type CreatorProfileTab,
} from './CreatorProfileHeader';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useDiscoverCreators } from '@/src/hooks/useDiscoverCreators';
import { typeStyle } from '@/src/theme/typography';
import { resolveListLoadState } from '@/src/ui/contentLoadState';
import { CREATOR_PROFILE_FLATLIST_KEYS } from '@/src/ui/creatorProfileFlatList';
import {
  PROFILE_VIDEO_GRID_ASPECT,
  PROFILE_VIDEO_GRID_COLUMNS,
  PROFILE_VIDEO_GRID_GAP,
  PROFILE_VIDEO_GRID_GUTTER,
  profileGridCellWidth,
} from '@/src/ui/personalProfile';

type Props = {
  creator: CreatorViewModel;
  collections: CollectionViewModel[];
  products: CatalogProductViewModel[];
  isLight: boolean;
  isSelf: boolean;
  followPending?: boolean;
  activeTab: CreatorProfileTab;
  collectionsLoading?: boolean;
  collectionsLoadingMore?: boolean;
  collectionsError?: string | null;
  productsLoading?: boolean;
  productsLoadingMore?: boolean;
  productsError?: string | null;
  onFollowPress: () => void;
  onSharePress: () => void;
  onTabChange: (tab: CreatorProfileTab) => void;
  onPressCollection: (collection: CollectionViewModel) => void;
  onPressProduct: (product: CatalogProductViewModel) => void;
  onAddToCart?: (product: CatalogProductViewModel) => AddToCartOutcome | Promise<AddToCartOutcome>;
  onEndReached?: () => void;
  onRetry?: () => void;
};

/**
 * Public creator storefront only. The logged-in You tab uses PersonalProfile.
 */
export function CreatorProfile({
  creator,
  collections,
  products,
  isLight,
  isSelf,
  followPending,
  activeTab,
  collectionsLoading,
  collectionsLoadingMore,
  collectionsError,
  productsLoading,
  productsLoadingMore,
  productsError,
  onFollowPress,
  onSharePress,
  onTabChange,
  onPressCollection,
  onPressProduct,
  onAddToCart,
  onEndReached,
  onRetry,
}: Props) {
  const { tokens } = useThemeMode();
  const onBuy = useProductBuyHandler();
  const [discoverExpanded, setDiscoverExpanded] = useState(false);
  const reduceMotion = usePrefersReducedMotion();
  const toggleDiscover = () => {
    if (!reduceMotion) LayoutAnimation.configureNext({
      duration: 220,
      create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      update: { type: LayoutAnimation.Types.easeInEaseOut },
      delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    });
    setDiscoverExpanded(value => !value);
  };
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const productColumns = shopColumns(screenWidth, fontScale);
  const gutter = tokens.space.md;
  const gap = tokens.space.sm;
  const videoCellWidth = profileGridCellWidth(
    screenWidth,
    PROFILE_VIDEO_GRID_GUTTER,
    PROFILE_VIDEO_GRID_GAP,
    PROFILE_VIDEO_GRID_COLUMNS,
  );
  const productCellWidth = profileGridCellWidth(screenWidth, gutter, gap, productColumns);
  const discover = useDiscoverCreators({
    enabled: discoverExpanded,
    excludeUserId: creator.userId,
    excludeUsername: creator.username,
  });

  const header = (
    <View style={{ paddingHorizontal: activeTab !== 'products' ? gutter : 0 }}>
      <CreatorProfileHeader
        creator={creator}
        isLight={isLight}
        isSelf={isSelf}
        followPending={followPending}
        activeTab={activeTab}
        onFollowPress={onFollowPress}
        onSharePress={onSharePress}
        onTabChange={onTabChange}
        discoverExpanded={discoverExpanded}
        onToggleDiscover={toggleDiscover}
        afterIdentity={discoverExpanded ? <DiscoverCreatorsSection items={discover.items} loading={discover.loading} error={discover.error} onRetry={discover.reload} /> : null}
      />
    </View>
  );

  const collectionContentStyle = [
    styles.content,
    { paddingHorizontal: PROFILE_VIDEO_GRID_GUTTER },
  ];
  const productContentStyle = [
    styles.content,
    { paddingHorizontal: gutter, paddingTop: tokens.space.xs },
  ];
  const videoRowStyle = [
    styles.row,
    { gap: PROFILE_VIDEO_GRID_GAP, marginBottom: PROFILE_VIDEO_GRID_GAP },
  ];
  const productRowStyle = [styles.row, { gap, marginBottom: gap }];

  const empty = (message: string) => (
    <EmptyState title={message} />
  );

  const collectionLoad = resolveListLoadState({
    itemCount: collections.length,
    fetching: Boolean(collectionsLoading),
    fetchingMore: collectionsLoadingMore,
    error: Boolean(collectionsError),
  });
  const productLoad = resolveListLoadState({
    itemCount: products.length,
    fetching: Boolean(productsLoading),
    fetchingMore: productsLoadingMore,
    error: Boolean(productsError),
  });

  if (activeTab !== 'products') {
    if (collectionLoad === 'skeleton') {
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
    if (collectionsError && collections.length === 0) {
      return (
        <View style={styles.centered}>
          {header}
          <FailureState error={collectionsError} onRetry={onRetry} />
        </View>
      );
    }
    return (
      <FlatList
        key={CREATOR_PROFILE_FLATLIST_KEYS.collections}
        data={collections}
        keyExtractor={(item) => item.collectionId}
        numColumns={PROFILE_VIDEO_GRID_COLUMNS}
        columnWrapperStyle={videoRowStyle}
        contentContainerStyle={collectionContentStyle}
        ListHeaderComponent={<>{header}{collectionsError ? <FailureState error={collectionsError} variant="inline" onRetry={onRetry} /> : null}</>}
        ListEmptyComponent={
          <View style={{ paddingHorizontal: gutter }}>{empty(activeTab === 'videos' ? 'No videos yet' : 'No collections yet')}</View>
        }
        ListFooterComponent={
          collectionLoad === 'contentPaginating' ? (
            <View style={{ marginVertical: tokens.space.md }}>
              <SkeletonGrid columns={PROFILE_VIDEO_GRID_COLUMNS} gap={PROFILE_VIDEO_GRID_GAP}>
                <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
                <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
                <CollectionTileSkeleton variant="public" aspectRatio={PROFILE_VIDEO_GRID_ASPECT} radius={0} />
              </SkeletonGrid>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={{ width: videoCellWidth }}>
            <PublicCollectionTile
              collection={item}
              aspectRatio={PROFILE_VIDEO_GRID_ASPECT}
              flush
              onPress={onPressCollection}
            />
          </View>
        )}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.4}
      />
    );
  }

  if (productLoad === 'skeleton') {
    return (
      <View style={[styles.centered, { paddingHorizontal: gutter }]}>
        {header}
        <View style={{ marginTop: tokens.space.md }}>
          <SkeletonGrid columns={productColumns} gap={gap}>
            <ProductCardSkeleton variant="related" />
            <ProductCardSkeleton variant="related" />
            <ProductCardSkeleton variant="related" />
            <ProductCardSkeleton variant="related" />
          </SkeletonGrid>
        </View>
      </View>
    );
  }
  if (productsError && products.length === 0) {
    return (
      <View style={[styles.centered, { paddingHorizontal: gutter }]}>
        {header}
        <FailureState error={productsError} onRetry={onRetry} />
      </View>
    );
  }

  return (
    <FlatList
      key={`${CREATOR_PROFILE_FLATLIST_KEYS.products}-${productColumns}`}
      data={products}
      keyExtractor={(item) => item.catalogProductId ?? item.id}
      numColumns={productColumns}
      columnWrapperStyle={productColumns > 1 ? productRowStyle : undefined}
      contentContainerStyle={productContentStyle}
      ListHeaderComponent={<>{header}{productsError ? <FailureState error={productsError} variant="inline" onRetry={onRetry} /> : null}</>}
      ListEmptyComponent={empty('No products yet')}
      ListFooterComponent={
        productLoad === 'contentPaginating' ? (
          <View style={{ marginVertical: tokens.space.md }}>
            <SkeletonGrid columns={productColumns} gap={gap}>
              <ProductCardSkeleton variant="related" />
              <ProductCardSkeleton variant="related" />
            </SkeletonGrid>
          </View>
        ) : null
      }
      renderItem={({ item }) => (
        <View style={{ width: productCellWidth, marginBottom: productColumns === 1 ? gap : 0 }}>
          <ProductCard
            product={item}
            variant="related"
            onBuy={item.studioCollectionId ? onPressProduct : item.catalogProductId ? onBuy : undefined}
            onPress={onPressProduct}
            onAddToCart={item.catalogProductId ? onAddToCart : undefined}
          />
        </View>
      )}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.4}
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: METRICS.space.listEnd,
  },
  row: {
    alignItems: 'flex-start',
  },
  centered: {
    flex: 1,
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
