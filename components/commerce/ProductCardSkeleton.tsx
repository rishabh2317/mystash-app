import { GridCardSkeleton } from './GridCardSkeleton';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { METRICS, raisedCardChrome } from '@/src/theme/tokens';

import { PRODUCT_CARD_LAYOUT, type ProductCardVariant } from './ProductCard';

type Props = {
  variant?: ProductCardVariant;
  mediaAspect?: number;
  compactRail?: boolean;
};

export function ProductCardSkeleton({ variant = 'standard', mediaAspect, compactRail }: Props) {
  const tokens = useThemeTokens();

  if (variant === 'collection') {
    return (
      <View
        style={[
          raisedCardChrome(tokens),
          {
            padding: tokens.space.sm,
            gap: tokens.space.sm,
          },
        ]}
      >
        <View style={[styles.row, { gap: tokens.space.sm }]}>
          <SkeletonBlock
            width={PRODUCT_CARD_LAYOUT.collectionThumbSize}
            height={PRODUCT_CARD_LAYOUT.collectionThumbSize}
            radius={tokens.radius.thumbnail}
          />
          <View style={[styles.body, { gap: tokens.space.xxs }]}>
            <SkeletonBlock width="40%" height={12} />
            <SkeletonBlock width="90%" height={16} />
            <SkeletonBlock width="70%" height={16} />
          </View>
        </View>
        <SkeletonBlock height={14} width="35%" />
        <SkeletonBlock height={18} />
        <SkeletonBlock height={18} />
      </View>
    );
  }

  if (variant === 'related') {
    return <GridCardSkeleton mediaAspect={mediaAspect} compactRail={compactRail} />;
  }

  if (variant === 'mini') {
    return (
      <View style={{ padding: 5, borderWidth: 1, borderColor: tokens.immersive.ring, borderRadius: tokens.radius.md, gap: tokens.space.xxs }}>
        <SkeletonBlock radius={tokens.radius.sm} style={{ aspectRatio: PRODUCT_CARD_LAYOUT.miniMediaAspect }} />
        <SkeletonBlock height={tokens.lineHeight.caption} />
      </View>
    );
  }

  if (variant === 'publicProfile') {
    return (
      <SkeletonBlock radius={tokens.radius.lg} style={[styles.publicPortrait, raisedCardChrome(tokens)]} />
    );
  }

  const thumb =
    variant === 'compact'
      ? PRODUCT_CARD_LAYOUT.compactThumb
      : PRODUCT_CARD_LAYOUT.standardThumb;
  return (
    <View
      style={[
        styles.card,
        {
          ...raisedCardChrome(tokens),
          padding: variant === 'compact' ? 8 : 10,
          gap: variant === 'compact' ? 8 : 10,
        },
      ]}
    >
      <View style={[styles.row, { gap: METRICS.space.sm }]}>
        <SkeletonBlock width={thumb} height={thumb} radius={tokens.radius.thumbnail} />
        <View style={[styles.body, { gap: METRICS.space.compactInset }]}>
          <SkeletonBlock width="40%" height={12} />
          <SkeletonBlock height={16} />
          <SkeletonBlock width="55%" height={14} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  body: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  publicPortrait: {
    width: '100%',
    aspectRatio: 1,
    height: undefined,
  },
});
