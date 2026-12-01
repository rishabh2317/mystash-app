import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from '@expo-google-fonts/inter';

import { Text } from '@/components/ui/Text';
import { AnalyticsPrivacyControls } from '@/src/analytics/PrivacyControls';
import { ThemeModeProvider, useThemeMode } from '@/contexts/ThemeContext';
import { AnalyticsHost } from '@/src/analytics/AnalyticsHost';
import { AuthProvider } from '@/contexts/AuthContext';
import '../../public/home/site-theme.css';

const websiteColors = {
  canvas: 'var(--paper)',
  canvasEnd: 'var(--paper)',
  canvasSoft: 'var(--paper)',
  canvasSoftEnd: 'var(--paper)',
  text: 'var(--ink)',
  textMuted: 'var(--muted)',
  surface: 'var(--surface)',
  outlineCard: 'var(--surface)',
  surfaceRaised: 'var(--surface)',
  surfaceSubtle: 'var(--layer)',
  border: 'var(--line)',
  divider: 'var(--line)',
  accent: 'var(--accent)',
  primary: 'var(--action)',
  danger: 'var(--error)',
};

function Privacy() {
  const [open, setOpen] = useState(false);
  const { tokens } = useThemeMode();

  return <>
    <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={{ padding: 12, backgroundColor: tokens.color.canvas }}>
      <Text style={{ color: tokens.color.textMuted, fontSize: 12 }}>Usage data preferences</Text>
    </Pressable>
    <Modal visible={open} onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: tokens.color.canvas, padding: 20 }}>
        <ScrollView><AnalyticsPrivacyControls /></ScrollView>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)}>
          <Text style={{ color: tokens.color.text }}>Close</Text>
        </Pressable>
      </View>
    </Modal>
  </>;
}

export default function Layout() {
  const [ready] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold });
  const proof = process.env.EXPO_PUBLIC_PUBLIC_STASH_PROOF === 'true';
  if (!ready) return null;

  return <SafeAreaProvider>
    <ThemeModeProvider initialMode="nebula" colorOverrides={websiteColors}>
      <AuthProvider>
        {!proof && <AnalyticsHost />}
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: websiteColors.canvas } }} />
        {!proof && <Privacy />}
      </AuthProvider>
    </ThemeModeProvider>
  </SafeAreaProvider>;
}
