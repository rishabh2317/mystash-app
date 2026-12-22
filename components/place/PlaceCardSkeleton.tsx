import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { raisedCardChrome } from '@/src/theme/tokens';
import { PRODUCT_CARD_LAYOUT, gridCardLayout } from '@/src/ui/productCardLayout';
import { FEED_MIN_HIT_TARGET } from '@/src/ui/feedA11y';

export function PlaceCardSkeleton() {
  const tokens = useThemeTokens();
  return <View style={[styles.card, raisedCardChrome(tokens)]}>
    <SkeletonBlock radius={0} style={{ width: '100%', height: undefined, aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect }} />
    <View style={gridCardLayout(tokens).body}>
      <SkeletonBlock height={tokens.lineHeight.caption} width="85%" />
      <SkeletonBlock height={tokens.lineHeight.micro} width="65%" />
      <View style={{ minHeight: FEED_MIN_HIT_TARGET, justifyContent: 'center' }}>
        <SkeletonBlock height={tokens.lineHeight.micro} width="48%" />
      </View>
    </View>
  </View>;
}
const styles = StyleSheet.create({ card: { width: '100%', overflow: 'hidden' } });
