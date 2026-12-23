import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { BUTTON } from '@/src/theme/controls';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { raisedCardChrome } from '@/src/theme/tokens';
import { PRODUCT_CARD_LAYOUT, gridCardLayout } from '@/src/ui/productCardLayout';

/** Reserve the same media, title, metadata and action rows as the loaded card. */
export function GridCardSkeleton({ mediaAspect, compactRail = false }: {
  mediaAspect?: number;
  compactRail?: boolean;
}) {
  const tokens = useThemeTokens();
  const layout = gridCardLayout(tokens, compactRail);
  return (
    <View style={[raisedCardChrome(tokens), { width: '100%' }]}>
      <SkeletonBlock radius={0} style={[layout.media, {
        aspectRatio: mediaAspect ?? PRODUCT_CARD_LAYOUT.relatedMediaAspect,
      }]} />
      <View style={[layout.body, { borderTopWidth: StyleSheet.hairlineWidth, borderColor: tokens.color.divider }]}>
        <SkeletonBlock height={tokens.lineHeight.label} width="85%" />
        <SkeletonBlock height={tokens.lineHeight.metadata} width="60%" />
      </View>
      <View style={{ paddingTop: compactRail ? tokens.space.xxs : tokens.space.xs,
        paddingHorizontal: compactRail ? tokens.space.xs : tokens.space.sm }}>
        <View style={{ minHeight: BUTTON.footer, justifyContent: 'center' }}>
          <SkeletonBlock height={tokens.lineHeight.metadata} width="48%" />
        </View>
      </View>
    </View>
  );
}
