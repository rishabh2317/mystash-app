import { BUTTON } from '@/src/theme/controls';
import React from 'react';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { METRICS, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';

export function ProfileShareButton({ onPress, filled = false }: { onPress: () => void; filled?: boolean }) {
  const { tokens } = useThemeMode();
  const colors = PRIMARY_ACTION_COLORS[tokens.mode];
  const hit = hitSlopToMinTarget(BUTTON.compact);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      hitSlop={{ top: hit, bottom: hit }}
      accessibilityLabel="Share profile"
      style={({ pressed }) => [
        styles.button,
        {
          borderRadius: tokens.radius.md,
          borderWidth: tokens.stroke.hairline,
          borderColor: filled ? 'transparent' : tokens.color.border,
          backgroundColor: filled ? colors.fill : tokens.color.surface,
          opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
        },
      ]}
    >
      <Text
        style={[
          typeStyle(tokens, 'cta'),
          {
            color: filled ? colors.onFill : tokens.color.text,
          },
        ]}
      >
        Share
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flex: 1,
    minHeight: BUTTON.compact,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: METRICS.space.sm,
  },
});
