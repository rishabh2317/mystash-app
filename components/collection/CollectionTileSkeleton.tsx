import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { METRICS, outlineCardChrome } from '@/src/theme/tokens';
import type { CollectionTileVariant } from './CollectionTile';

type Props = {
  variant?: CollectionTileVariant;
  aspectRatio?: number;
  radius?: number;
};

export function CollectionTileSkeleton({ variant = 'tile', aspectRatio, radius }: Props) {
  const tokens = useThemeTokens();

  if (variant === 'public') {
    return (
      <SkeletonBlock
        radius={radius ?? tokens.radius.md}
        style={{
          width: '100%',
          height: undefined,
          aspectRatio: aspectRatio ?? 9 / 14,
        }}
      />
    );
  }

  if (variant === 'creatorRail') {
    return (
      <View style={[outlineCardChrome(tokens), { padding: METRICS.space.compactInset, borderRadius: tokens.radius.lg }]}>
        <SkeletonBlock style={{ aspectRatio: 9 / 14 }} />
        <View style={{ paddingTop: tokens.space.xs, gap: METRICS.space.hair }}>
          <SkeletonBlock height={tokens.lineHeight.label} width="80%" />
          <SkeletonBlock height={tokens.lineHeight.metadata} width="60%" />
        </View>
      </View>
    );
  }

  if (variant === 'personal') {
    return (
      <View style={[outlineCardChrome(tokens), { gap: METRICS.space.compactInset, borderWidth: StyleSheet.hairlineWidth }]}>
        <SkeletonBlock radius={tokens.radius.lg} style={{ aspectRatio: 1 }} />
        <View style={{ paddingHorizontal: tokens.space.xs, paddingVertical: tokens.space.xxs, gap: METRICS.space.xxs }}>
          <SkeletonBlock height={tokens.lineHeight.supporting} width="80%" />
          <SkeletonBlock height={tokens.lineHeight.caption} width="45%" />
        </View>
      </View>
    );
  }

  if (variant === 'reel') {
    return (
      <View style={{ gap: tokens.space.xs }}>
        <SkeletonBlock style={{ aspectRatio: 4 / 5 }} />
        <SkeletonBlock height={tokens.lineHeight.label} width="85%" />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.tile,
        {
          ...outlineCardChrome(tokens),
          borderRadius: tokens.radius.card,
        },
      ]}
    >
      <SkeletonBlock radius={0} style={[styles.thumb, aspectRatio != null && {aspectRatio}]} />
      <View style={{ padding: METRICS.space.controlInset, gap: METRICS.space.hair }}>
        <SkeletonBlock height={tokens.lineHeight.supporting} />
        <SkeletonBlock height={tokens.lineHeight.metadata} width="60%" />
        <SkeletonBlock height={tokens.lineHeight.metadata} width="45%" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flex: 1,
  },
  thumb: {
    width: '100%',
    height: undefined,
    aspectRatio: 9 / 12,
  },
});
