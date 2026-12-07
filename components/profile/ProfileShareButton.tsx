import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';

export function ProfileShareButton({ onPress, filled = false }: { onPress: () => void; filled?: boolean }) {
  const { tokens } = useThemeMode();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityLabel="Share profile"
      style={({ pressed }) => [
        styles.button,
        {
          borderRadius: tokens.radius.md,
          borderWidth: tokens.stroke.hairline,
          borderColor: filled ? 'transparent' : tokens.color.border,
          backgroundColor: filled ? tokens.color.primary : tokens.color.surface,
          opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
        },
      ]}
    >
      <Text
        style={[
          typeStyle(tokens, 'tileMeta'),
          {
            color: filled ? tokens.color.onPrimary : tokens.color.text,
            fontFamily: tokens.fontFamily.semibold,
            fontSize: tokens.fontSize.caption,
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
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
});
