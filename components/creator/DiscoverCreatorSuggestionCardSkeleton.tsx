import { BUTTON } from '@/src/theme/controls';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { METRICS, outlineCardChrome, raisedCardChrome } from '@/src/theme/tokens';

type Props = {
  exploreWidth?: number;
  variant?: 'compact' | 'detail';
};

export function DiscoverCreatorSuggestionCardSkeleton({ variant = 'detail', exploreWidth }: Props) {
  const tokens = useThemeTokens();

  if (variant === 'compact') {
    const avatar = exploreWidth ? 48 : 56;
    return (
      <View
        style={[
          styles.compactCard,
          exploreWidth ? {
            ...raisedCardChrome(tokens), width: exploreWidth, borderWidth: 0,
            paddingHorizontal: tokens.space.xs, paddingTop: tokens.space.xs,
            paddingBottom: tokens.space.xs, gap: tokens.space.xxs,
          } : {
            ...outlineCardChrome(tokens),
            borderRadius: tokens.radius.md,
          },
        ]}
      >
        <SkeletonBlock width={avatar} height={avatar} radius={tokens.radius.pill} />
        <SkeletonBlock height={tokens.lineHeight.label} width="70%" />
        <SkeletonBlock height={tokens.lineHeight.metadata} width="85%" />
        <SkeletonBlock height={BUTTON.compact} radius={tokens.radius.md} style={{ marginTop: METRICS.space.hair }} />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.detailCard,
        {
          ...outlineCardChrome(tokens),
          borderRadius: tokens.radius.md,
        },
      ]}
    >
      <View style={[styles.detailHeader, { gap: tokens.space.sm }]}>
        <SkeletonBlock width={56} height={56} radius={28} />
        <View style={styles.detailIdentity}>
          <SkeletonBlock height={16} width="50%" />
          <SkeletonBlock height={12} width="40%" />
        </View>
        <SkeletonBlock width={72} height={BUTTON.compact} radius={tokens.radius.md} style={{ marginTop: METRICS.space.hair }} />
      </View>
      <View style={[styles.mediaRow, { gap: tokens.space.xxs }]}>
        <SkeletonBlock radius={tokens.radius.sm} style={styles.mediaCell} />
        <SkeletonBlock radius={tokens.radius.sm} style={styles.mediaCell} />
        <SkeletonBlock radius={tokens.radius.sm} style={styles.mediaCell} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  compactCard: {
    width: 132,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: METRICS.space.controlInset,
    paddingTop: METRICS.space.sm,
    paddingBottom: METRICS.space.controlInset,
    alignItems: 'center',
    gap: METRICS.space.compactInset,
  },
  detailCard: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: METRICS.space.sm,
    gap: METRICS.space.controlInset,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailIdentity: {
    flex: 1,
    minWidth: 0,
    gap: METRICS.space.compactInset,
  },
  mediaRow: {
    flexDirection: 'row',
  },
  mediaCell: {
    flex: 1,
    aspectRatio: 1,
    height: undefined,
  },
});
