import { BUTTON } from '@/src/theme/controls';
import React from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { METRICS, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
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
  const colors = PRIMARY_ACTION_COLORS[tokens.mode];
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled || pending, busy: pending }} disabled={disabled || pending} onPress={onPress}
      style={{ minHeight: roomy ? BUTTON.touchTarget : MIN_TOUCH_TARGET, minWidth: BUTTON.touchTarget, maxWidth: '100%', alignSelf: role === 'link' ? 'center' : 'flex-start', alignItems: role === 'link' ? 'flex-end' : 'flex-start', justifyContent: 'center' }}>
      {({ pressed }) => (
        <View style={[{ backgroundColor: colors.tint,
          borderRadius: tokens.radius.compact, minWidth: roomy ? 72 : 44, minHeight: roomy ? BUTTON.filter : BUTTON.compact, paddingHorizontal: tokens.space.xs,
          maxWidth: '100%', flexDirection: 'row', gap: tokens.space.xxs, paddingVertical: METRICS.space.badgeInset, justifyContent: 'center', alignItems: 'center', opacity: disabled ? 0.55 : pressed ? tokens.motion.pressOpacity : 1,
        }]}>
          {pending && <ActivityIndicator size="small" color={colors.ink} />}
          <Text style={[typeStyle(tokens, 'tileTitle'), { flexShrink: 1, color: colors.ink }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
