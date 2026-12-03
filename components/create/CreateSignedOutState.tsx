import { EmptyState } from '@/components/status/EmptyState';
import React from 'react';
import { Image, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';

import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { CREATE_COPY } from '@/src/ui/createCopy';

const HERO = require('../../assets/images/creator_studio_signed_out_hero.png');

type Props = {
  onGoToProfile: () => void;
};

/**
 * Creator Studio signed-out empty state. Presentation only — parents own
 * the Profile destination.
 */
export function CreateSignedOutState({ onGoToProfile }: Props) {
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
      <EmptyState title={CREATE_COPY.signInTitle} body={CREATE_COPY.signInBody}
        action="Go to Profile" onAction={onGoToProfile} artwork={<Image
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
