import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { raisedCardChrome } from '@/src/theme/tokens';

import { PRODUCT_CARD_LAYOUT, gridCardLayout } from '@/src/ui/productCardLayout';

export function StashCategoryCardSkeleton({aspectRatio}: {aspectRatio?:number} = {}) {
  const tokens = useThemeTokens();
  const layout = gridCardLayout(tokens);
  const collageRadius = tokens.radius.card;
  const innerRadius = tokens.radius.thumbnail;

  return (
    <View
      style={[
        styles.card,
        raisedCardChrome(tokens),
      ]}
    >
      <View
        style={[
          styles.collage,
          aspectRatio != null && {aspectRatio},
          layout.media,
          { gap: PRODUCT_CARD_LAYOUT.collageGutter },
        ]}
      >
        <View style={[styles.row, { gap: PRODUCT_CARD_LAYOUT.collageGutter }]}>
          <SkeletonBlock radius={collageRadius} style={[styles.cell, { borderTopLeftRadius: collageRadius, borderTopRightRadius: innerRadius, borderBottomLeftRadius: innerRadius, borderBottomRightRadius: innerRadius }]} />
          <SkeletonBlock radius={innerRadius} style={styles.cell} />
        </View>
        <View style={[styles.row, { gap: PRODUCT_CARD_LAYOUT.collageGutter }]}>
          <SkeletonBlock radius={innerRadius} style={styles.cell} />
          <SkeletonBlock radius={collageRadius} style={[styles.cell, { borderBottomRightRadius: collageRadius }]} />
        </View>
      </View>
      <View style={[layout.body, aspectRatio != null && { paddingTop: tokens.space.xs }, { paddingBottom: tokens.space.sm }]}>
        <SkeletonBlock height={tokens.lineHeight.label} width="70%" />
        <SkeletonBlock height={tokens.lineHeight.metadata} width="40%" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
  },
  collage: {
    width: '100%',
    aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  cell: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    height: undefined,
  },
});
