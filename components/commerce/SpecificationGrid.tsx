import { METRICS } from '@/src/theme/tokens';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';

type Props = {
  specifications: Record<string, string>;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
};

export function SpecificationGrid({ specifications }: Props) {
  const { tokens } = useThemeMode();
  const entries = Object.entries(specifications);
  if (!entries.length) return null;

  return (
    <View style={styles.wrap} accessibilityRole="summary">
      <Text style={[styles.heading, { color: tokens.color.text }]}>Specifications</Text>
      {entries.map(([key, value]) => (
        <View key={key} style={[styles.row, { borderBottomColor: tokens.color.divider }]}>
          <Text style={[styles.key, { color: tokens.color.textMuted }]}>{key}</Text>
          <Text style={[styles.value, { color: tokens.color.text }]}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: METRICS.space.md, gap: 0 },
  heading: { fontSize: METRICS.fontSize.title, fontWeight: METRICS.fontWeight.extraBold, marginBottom: METRICS.space.xs },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: METRICS.space.sm,
    paddingVertical: METRICS.space.controlInset,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  key: { flex: 1, fontSize: METRICS.fontSize.supporting, fontWeight: METRICS.fontWeight.semibold },
  value: { flex: 1.2, fontSize: METRICS.fontSize.supporting, textAlign: 'right', fontWeight: METRICS.fontWeight.medium },
});
