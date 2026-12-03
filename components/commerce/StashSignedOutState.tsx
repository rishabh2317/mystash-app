import { EmptyState } from '@/components/status/EmptyState';
import React from 'react';
import { Image, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';

import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { BAG_COPY } from '@/src/ui/contracts';

const HERO = require('../../assets/images/my_stash_empty_state.png');

type Props = {
  onSignIn: () => void;
};

/**
 * My Stash signed-out empty state. Presentation only — parents own
 * the Sign in destination.
 */
export function StashSignedOutState({ onSignIn }: Props) {
  const tokens = useThemeTokens();
  const { width, height } = useWindowDimensions();
  const heroHeight = Math.min(width * 0.9, height * 0.42, 380);

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.content,
        {
          paddingHorizontal: tokens.space.lg,
          paddingTop: tokens.space.md,
          paddingBottom: tokens.space.xl,
          gap: tokens.space.lg,
        },
      ]}
    >
      <EmptyState title={BAG_COPY.signInTitle} body={BAG_COPY.signInBody}
        action="Sign in" onAction={onSignIn} artwork={<Image
        source={HERO}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
        importantForAccessibility="no"
        style={{ width: '100%', height: heroHeight }}
      />} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
