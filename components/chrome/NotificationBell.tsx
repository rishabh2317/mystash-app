import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';

export function NotificationBell({ unread, color, dotColor }: { unread: number; color?: string; dotColor?: string }) {
  const { tokens } = useThemeMode();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.icon}>
      <Ionicons name="notifications-outline" size={ICON.toolbar} color={color ?? tokens.color.text} />
      {unread > 0 && <View style={[styles.dot, { backgroundColor: dotColor ?? tokens.color.success }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 2, right: 2, width: 7, height: 7, borderRadius: 4 },
});
