import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { METRICS, raisedCardChrome } from '@/src/theme/tokens';

export function ShareActivityCardSkeleton() {
  const tokens = useThemeTokens();
  return (
    <View
      style={[
        styles.wrap,
        {
          ...raisedCardChrome(tokens, 'grouped'),
          borderRadius: tokens.radius.lg,
        },
      ]}
    >
      <View style={styles.card}>
        <SkeletonBlock width={48} height={48} radius={tokens.radius.thumbnail} />
        <View style={styles.body}>
          <SkeletonBlock height={14} width="60%" />
          <SkeletonBlock height={13} />
          <SkeletonBlock height={12} width="35%" />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: METRICS.space.sm,
    paddingHorizontal: METRICS.space.sm,
    paddingVertical: METRICS.space.sm,
  },
  body: {
    flex: 1,
    gap: METRICS.space.compactInset,
  },
});
