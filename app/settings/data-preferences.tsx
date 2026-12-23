import React from 'react';
import { ScrollView } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsSection } from '@/components/settings/SettingsSection';
import { useThemeMode } from '@/contexts/ThemeContext';
import { AnalyticsPrivacyControls } from '@/src/analytics/PrivacyControls';
import { SETTINGS_COPY } from '@/src/ui/settingsHub';

export default function DataPreferencesScreen() {
  const { tokens } = useThemeMode();
  const router = useRouter();
  return (
    <ScrollView style={{ backgroundColor: tokens.color.canvas }}
      contentContainerStyle={{ padding: tokens.space.screenGutter, gap: tokens.space.listGap, paddingBottom: tokens.space.xxl }}>
      <AnalyticsPrivacyControls />
      <SettingsSection title="Privacy">
        <SettingsRow variant="navigation" icon="hand-left-outline" title="Blocked accounts"
          onPress={() => router.push('/settings/blocked-accounts' as Href)} />
        <SettingsRow variant="navigation" icon="shield-checkmark-outline" title={SETTINGS_COPY.privacy}
          onPress={() => router.push('/settings/privacy' as Href)} />
      </SettingsSection>
    </ScrollView>
  );
}
