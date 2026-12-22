import React from 'react';
import { useWindowDimensions, View } from 'react-native';

import { CollectionBanner } from './CollectionBanner';
import { ProductCardSkeleton } from '@/components/commerce/ProductCardSkeleton';
import { CollectionTileSkeleton } from '@/components/collection/CollectionTileSkeleton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { SkeletonStack } from '@/components/status/SkeletonStack';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { collectionMediaFrameSize, COLLECTION_SCROLL_HORIZONTAL_PADDING } from '@/src/ui/collectionLayout';

export function CollectionPageSkeleton() {
  const tokens = useThemeTokens();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const frame = collectionMediaFrameSize({ screenWidth, screenHeight });
  const pad = COLLECTION_SCROLL_HORIZONTAL_PADDING;
  return (
    <SkeletonStack gap={tokens.space.lg} style={{ paddingHorizontal: pad, paddingBottom: tokens.space.xxl }}>
      <CollectionBanner>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.md, opacity: 0.35 }}>
          <SkeletonBlock radius={tokens.radius.xl} width={frame.width} height={frame.height} />
          <View style={{ flex: 1, gap: tokens.space.sm }}>
            <SkeletonBlock height={20} />
            <SkeletonBlock height={20} width="85%" />
            <SkeletonBlock height={14} width="55%" />
            <SkeletonBlock height={14} width="70%" />
            <SkeletonBlock height={44} radius={tokens.radius.md} />
          </View>
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: tokens.space.sm,
            opacity: 0.35,
          }}
        >
          <SkeletonBlock width={40} height={40} radius={20} />
          <SkeletonBlock height={14} width="40%" />
        </View>
      </CollectionBanner>
      <SkeletonBlock height={20} width="55%" />
      <ProductCardSkeleton variant="collection" />
      <ProductCardSkeleton variant="collection" />
      <View style={{ flexDirection: 'row', gap: tokens.space.sm }}>
        <View style={{ flex: 1 }}>
          <CollectionTileSkeleton variant="public" />
        </View>
        <View style={{ flex: 1 }}>
          <CollectionTileSkeleton variant="public" />
        </View>
      </View>
    </SkeletonStack>
  );
}
