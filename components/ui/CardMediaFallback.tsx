import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { ICON } from '@/src/theme/controls';
import { PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';

export function CardMediaFallback({ icon }: { icon: 'bag-handle-outline' | 'location-outline' }) {
  const tokens = useThemeTokens();
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, {
      alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.color.surfaceSubtle,
    }]}>
      <View style={{ backgroundColor: accent.tint, padding: tokens.space.xs, borderRadius: tokens.radius.pill }}>
        <Ionicons accessible={false} name={icon} color={accent.ink} size={ICON.card} />
      </View>
    </View>
  );
}
