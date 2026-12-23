import { PressFeedback } from '@/components/ui/PressFeedback';
import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { METRICS, IMMERSIVE_TOKENS } from '@/src/theme/tokens';
import { formatEngagementCount } from '@/src/ui/formatEngagementCount';

export const reelStyles = StyleSheet.create({
  target: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shadow: {
    textShadowColor: IMMERSIVE_TOKENS.textShadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  icon: { height: ICON.heart, justifyContent: 'center' },
  count: { fontSize: METRICS.fontSize.metadata, lineHeight: METRICS.lineHeight.metadata, textAlign: 'center', includeFontPadding: false },
});

type Props = {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  pressed?: boolean;
  count: number;
};

// The parent control owns the press, accessibility label and interaction state.
export function ReelReaction({ icon, count, pressed = false }: Props) {
  const { tokens } = useThemeMode();
  const heart = icon === 'heart' || icon === 'heart-outline';
  return (
    <>
      <PressFeedback pressed={pressed} style={reelStyles.icon}>
        <Ionicons name={icon} size={heart ? ICON.heart : ICON.reaction} color={tokens.immersive.icon} style={reelStyles.shadow} />
      </PressFeedback>
      <Text
        numberOfLines={1}
        style={[reelStyles.count, reelStyles.shadow, {
          fontFamily: tokens.fontFamily.semibold,
          color: tokens.immersive.text,
        }]}
      >
        {formatEngagementCount(count)}
      </Text>
    </>
  );
}
