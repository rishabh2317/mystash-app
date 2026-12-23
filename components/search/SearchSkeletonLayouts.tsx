import { DiscoverCreatorSuggestionCardSkeleton } from '@/components/creator/DiscoverCreatorSuggestionCardSkeleton';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import React from 'react';
import { EXPLORE_ASPECT, exploreLayout } from '@/src/ui/exploreLayout';
import { useWindowDimensions, View } from 'react-native';

import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { ProductCardSkeleton } from '@/components/commerce/ProductCardSkeleton';
import { StashCategoryCardSkeleton } from '@/components/commerce/StashCategoryCardSkeleton';
import { CreatorCardSkeleton } from '@/components/creator/CreatorCardSkeleton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { SkeletonGrid, SkeletonStack } from '@/components/status/SkeletonStack';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import type { SearchEntityType } from '@/src/services/searchApi';

function useExploreLayout() {
  const { width, fontScale } = useWindowDimensions();
  return exploreLayout(width, fontScale);
}

export function CreatorRailSkeleton() {
  const tokens = useThemeTokens();
  const { creator } = useExploreLayout();
  return <View style={{ gap:tokens.space.actionHeadingGap, overflow:'hidden' }}>
    <View style={{height:MIN_TOUCH_TARGET,justifyContent:'center'}}><SkeletonBlock height={18} width={132} /></View>
    <View style={{flexDirection:'row',gap:tokens.space.railGap}}>
      {[0,1,2].map(id => <DiscoverCreatorSuggestionCardSkeleton key={id} variant="compact" exploreWidth={creator} />)}
    </View>
  </View>;
}

export function SearchDiscoverSkeleton() {
  const tokens = useThemeTokens();
  const { collection, product } = useExploreLayout();
  return (
    <SkeletonStack gap={tokens.space.sectionGap}>
      <View style={{ gap: tokens.space.headingGap }}>
        <SkeletonBlock height={16} width={100} />
        <View style={{ flexDirection: 'row', gap: tokens.space.railGap, overflow: 'hidden' }}>
          {[0,1,2].map(id => <View key={id} style={{ width: collection }}>
            <CollectionTileSkeleton variant="public" aspectRatio={EXPLORE_ASPECT.collection} />
          </View>)}
        </View>
      </View>
      <CreatorRailSkeleton />
      <View style={{ gap: tokens.space.headingGap }}>
        <SkeletonBlock height={16} width={140} />
        <SkeletonGrid columns={2} gap={tokens.space.gridGap}>
          <StashCategoryCardSkeleton aspectRatio={EXPLORE_ASPECT.shelf} />
          <StashCategoryCardSkeleton aspectRatio={EXPLORE_ASPECT.shelf} />
        </SkeletonGrid>
      </View>
      <View style={{ gap: tokens.space.headingGap }}>
        <SkeletonBlock height={16} width={90} />
        <View style={{ flexDirection: 'row', gap: tokens.space.railGap, overflow: 'hidden' }}>
          {[0,1,2].map(id => <View key={id} style={{ width: product }}>
            <ProductCardSkeleton variant="related" compactRail mediaAspect={EXPLORE_ASPECT.featured} />
          </View>)}
        </View>
      </View>
    </SkeletonStack>
  );
}

export function SearchResultsSkeleton({ entityType, rows = 2 }: { entityType?: SearchEntityType; rows?: number }) {
  const tokens = useThemeTokens();
  const { columns } = useExploreLayout();
  if (entityType === 'creator') {
    return <SkeletonStack gap={tokens.space.listGap}>{Array.from({length: rows}, (_, id) => <CreatorCardSkeleton key={id}/>)}</SkeletonStack>;
  }
  return (
    <SkeletonGrid columns={columns} gap={tokens.space.gridGap}>
      {Array.from({length: columns * rows}, (_, id) => entityType === 'product'
        ? <ProductCardSkeleton key={id} variant="related" mediaAspect={EXPLORE_ASPECT.product} />
        : <CollectionTileSkeleton key={id} aspectRatio={EXPLORE_ASPECT.collectionResult} />)}
    </SkeletonGrid>
  );
}

export function SearchMoreSkeleton({ entityType }: { entityType?: SearchEntityType }) {
  return <SearchResultsSkeleton entityType={entityType} rows={1} />;
}
