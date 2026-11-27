import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { publicStashManagementColors } from '@/src/theme/tokens';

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
      borderRadius: tokens.radius.lg, borderColor: outline ? colors.muted : colors.action,
      backgroundColor: outline ? 'transparent' : colors.action,
      opacity: disabled ? 0.45 : pressed ? tokens.motion.pressOpacity : 1,
    }]}>
    {busy ? <ActivityIndicator color={foreground} /> : icon ? <Ionicons accessible={false} name={icon} size={20} color={foreground} /> : null}
    <Text style={{ color: foreground, textAlign: 'center', flexShrink: 1, fontSize: 15, fontFamily: tokens.fontFamily.semibold }}>{label}</Text>
  </Pressable>;
}

export function ManagementHeader({ title, onBack, onHelp, disabled }: {
  title: string; onBack: () => void; onHelp?: () => void; disabled?: boolean;
}) {
  const { colors, tokens } = useManagementTheme();
  return <View style={styles.header}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={disabled} onPress={onBack} style={styles.iconButton}>
      <Ionicons name="chevron-back" size={25} color={colors.ink} />
    </Pressable>
    <Text accessibilityRole="header" style={{ flex: 1, fontSize: 22, color: colors.ink, fontFamily: tokens.fontFamily.bold }}>{title}</Text>
    {onHelp ? <Pressable accessibilityRole="button" accessibilityLabel="Publication help" onPress={onHelp} style={styles.iconButton}>
      <Ionicons name="help-circle-outline" size={25} color={colors.ink} />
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
  button: { minHeight: 49, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  track: { width: 44, height: 27, borderRadius: 14, padding: 2, justifyContent: 'center' },
  thumb: { width: 23, height: 23, borderRadius: 12 },
});
