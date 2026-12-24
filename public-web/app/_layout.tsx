import { CollectionEngagementProvider } from '@/src/services/collectionEngagement';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from '@expo-google-fonts/inter';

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

// Metro exports font modules as URL strings on web. Register the same bundled faces without waiting for five downloads before
// mounting the router. Browsers fetch only the faces used by the current route.
const faces = { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold };
const fontRules = Object.entries(faces).map(([family, file]) =>
  `@font-face{font-family:${family};src:url("${String(file)}") format("truetype");font-display:swap}`
).join('\n');

export default function Layout() {
  const proof = process.env.EXPO_PUBLIC_PUBLIC_STASH_PROOF === 'true';


  return <SafeAreaProvider>
    <style>{fontRules}</style>
    <ThemeModeProvider initialMode="nebula" colorOverrides={websiteColors}>
      <AuthProvider>
        {!proof && <AnalyticsHost />}
        <CollectionEngagementProvider><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: websiteColors.canvas } }} /></CollectionEngagementProvider>
        {!proof && <Privacy />}
      </AuthProvider>
    </ThemeModeProvider>
  </SafeAreaProvider>;
}
