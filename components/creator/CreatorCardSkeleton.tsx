import { METRICS, RADII } from '@/src/theme/tokens';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { outlineCardChrome } from '@/src/theme/tokens';

export function CreatorCardSkeleton() {
  const tokens = useThemeTokens();
  return (
    <View
      style={[
        styles.card,
        {
          ...outlineCardChrome(tokens),
        },
      ]}
    >
      <SkeletonBlock width={44} height={44} radius={22} />
      <View style={styles.body}>
        <SkeletonBlock height={16} width="55%" />
        <SkeletonBlock height={13} width="35%" />
        <SkeletonBlock height={12} width="70%" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: METRICS.space.controlInset,
    padding: METRICS.space.xs,
    borderRadius: RADII.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1, gap: METRICS.space.compactInset },
});
