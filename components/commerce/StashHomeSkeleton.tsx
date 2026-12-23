import { SPACING } from '@/src/theme/spacing';
import React from 'react';
import { View } from 'react-native';

import { ProductCardSkeleton } from '@/components/commerce/ProductCardSkeleton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { SkeletonGrid, SkeletonStack } from '@/components/status/SkeletonStack';
import { useThemeTokens } from '@/src/theme/useThemeTokens';

const GUTTER = SPACING.screenGutter;
const GRID_GAP = SPACING.gridGap;

export function StashHomeSkeleton({columns = 2}: {columns?: 1 | 2}) {
  const tokens = useThemeTokens();
  return (
    <SkeletonStack gap={tokens.space.sectionGap} style={{ paddingHorizontal: GUTTER, paddingTop: tokens.space.xs }}>
      <View style={{ gap: tokens.space.actionHeadingGap }}>
        <View style={{ minHeight: tokens.space.xxl, justifyContent: 'center' }}>
          <SkeletonBlock height={tokens.lineHeight.label} width={140} />
        </View>
        <SkeletonGrid columns={columns} gap={GRID_GAP}>
          <ProductCardSkeleton variant="related" />
          <ProductCardSkeleton variant="related" />
          <ProductCardSkeleton variant="related" />
          <ProductCardSkeleton variant="related" />
        </SkeletonGrid>
      </View>
    </SkeletonStack>
  );
}
