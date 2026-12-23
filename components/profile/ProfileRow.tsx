import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useThemeMode } from '@/contexts/ThemeContext';
import { METRICS, outlineCardChrome } from '@/src/theme/tokens';

export function ProfileRow({
  icon,
  label,
  value,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  action?: () => void;
}) {
  const { tokens } = useThemeMode();

  return (
    <TouchableOpacity activeOpacity={action ? 0.8 : 1} onPress={action} disabled={!action}>
      <View
        style={[
          styles.rowCard,
          {
            ...outlineCardChrome(tokens),
            borderRadius: tokens.radius.lg,
          },
        ]}
      >
        <Ionicons name={icon} size={ICON.inline} color={tokens.color.icon} />
        <View style={styles.rowTextWrap}>
          <Text style={[styles.rowLabel, { color: tokens.color.textMuted }]}>{label}</Text>
          <Text style={[styles.rowValue, { color: tokens.color.text }]}>{value}</Text>
        </View>
        {action ? (
          <Ionicons name="chevron-forward-outline" size={ICON.chevron} color={tokens.color.textMuted} />
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  rowCard: {
    borderWidth: 1,
    paddingHorizontal: METRICS.space.sm,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: METRICS.space.controlInset,
  },
  rowTextWrap: {
    flex: 1,
  },
  rowLabel: {
    fontSize: METRICS.fontSize.metadata,
    fontWeight: METRICS.fontWeight.semibold,
  },
  rowValue: {
    marginTop: METRICS.space.hair,
    fontSize: METRICS.fontSize.supporting,
    fontWeight: METRICS.fontWeight.bold,
  },
});
