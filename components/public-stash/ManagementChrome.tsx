import { ICON } from '@/src/theme/controls';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { METRICS, publicStashManagementColors } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

export type ManagementIcon = React.ComponentProps<typeof Ionicons>['name'];

export function useManagementTheme() {
  const { tokens } = useThemeMode();
  return { tokens, colors: publicStashManagementColors(tokens) };
}

export function ManagementButton({ label, icon, onPress, outline, disabled, busy }: {
  label: string; icon?: ManagementIcon; onPress: () => void; outline?: boolean; disabled?: boolean; busy?: boolean;
}) {
  const { colors, tokens } = useManagementTheme();
  const foreground = outline ? colors.ink : colors.onAction;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy, busy }}
    onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [styles.button, {
      borderRadius: tokens.radius.md, paddingHorizontal: tokens.space.sm, paddingVertical: tokens.space.xs, gap: tokens.space.xxs, borderColor: outline ? colors.muted : colors.action,
      backgroundColor: outline ? 'transparent' : colors.action,
      opacity: disabled ? 0.45 : pressed ? tokens.motion.pressOpacity : 1,
    }]}>
    {busy ? <ActivityIndicator color={foreground} /> : icon ? <Ionicons accessible={false} name={icon} size={ICON.inline} color={foreground} /> : null}
    <Text style={[typeStyle(tokens, 'cta'), { color: foreground, textAlign: 'center', flexShrink: 1 }]}>{label}</Text>
  </Pressable>;
}

export function ManagementHeader({ title, onBack, onHelp, disabled }: {
  title: string; onBack: () => void; onHelp?: () => void; disabled?: boolean;
}) {
  const { colors, tokens } = useManagementTheme();
  return <View style={[styles.header, { gap: tokens.space.xxs, paddingHorizontal: tokens.space.xs, paddingVertical: tokens.space.xxs }]}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={disabled} onPress={onBack} style={styles.iconButton}>
      <Ionicons name="chevron-back" size={ICON.navigation} color={colors.ink} />
    </Pressable>
    <Text accessibilityRole="header" style={[typeStyle(tokens, 'chromeTitle'), { flex: 1, color: colors.ink }]}>{title}</Text>
    {onHelp ? <Pressable accessibilityRole="button" accessibilityLabel="Publication help" onPress={onHelp} style={styles.iconButton}>
      <Ionicons name="help-circle-outline" size={ICON.card} color={colors.ink} />
    </Pressable> : null}
  </View>;
}

export function ManagementSwitch({ label, value, disabled, onChange }: {
  label: string; value: boolean; disabled?: boolean; onChange: (value: boolean) => void;
}) {
  const { colors, tokens } = useManagementTheme();
  return <Pressable accessibilityRole="switch" accessibilityLabel={label}
    accessibilityState={{ checked: value, disabled }} onPress={() => onChange(!value)} disabled={disabled}
    style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.45 : pressed ? tokens.motion.pressOpacity : 1 }]}>
    <View style={[styles.track, {
      backgroundColor: value ? colors.sage : colors.neutralSwitch,
      alignItems: value ? 'flex-end' : 'flex-start',
    }]}>
      <View style={[styles.thumb, { backgroundColor: colors.thumb }]} />
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  header: { flexDirection: 'row', alignItems: 'center' },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  track: { width: 38, height: 23, borderRadius: METRICS.radius.md, padding: METRICS.space.hair, justifyContent: 'center' },
  thumb: { width: 19, height: 19, borderRadius: METRICS.radius.preview },
});
