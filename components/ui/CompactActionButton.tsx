import React from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { FIND_ACTION_INK, stashFilterChipChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

export function CompactActionButton({ label, accessibilityLabel = label, onPress, disabled, pending = false, role = 'button', roomy = false }: {
  label: string;
  accessibilityLabel?: string;
  role?: 'link' | 'button';
  pending?: boolean;
  roomy?: boolean;
  onPress(): void;
  disabled?: boolean;
}) {
  const { tokens } = useThemeMode();
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled || pending, busy: pending }} disabled={disabled || pending} onPress={onPress}
      style={{ minHeight: roomy ? 48 : 44, minWidth: 48, maxWidth: '100%', alignSelf: role === 'link' ? 'center' : 'flex-start', alignItems: role === 'link' ? 'flex-end' : 'flex-start', justifyContent: 'center' }}>
      {({ pressed }) => (
        <View style={[stashFilterChipChrome(tokens, pressed), {
          borderRadius: tokens.radius.sm, minWidth: roomy ? 72 : 44, minHeight: roomy ? 38 : 28, paddingHorizontal: tokens.space.xs,
          maxWidth: '100%', flexDirection: 'row', gap: tokens.space.xxs, paddingVertical: 3, justifyContent: 'center', alignItems: 'center', opacity: disabled ? 0.55 : 1,
        }]}>
          {pending && <ActivityIndicator size="small" color={FIND_ACTION_INK[tokens.mode]} />}
          <Text style={[typeStyle(tokens, 'tileTitle'), { flexShrink: 1, color: FIND_ACTION_INK[tokens.mode] }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
