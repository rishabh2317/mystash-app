import { Stack } from 'expo-router';

import { TopBar } from '@/components/chrome/TopBar';
import { SETTINGS_COPY } from '@/src/ui/settingsHub';
import { NOTIFICATIONS_COPY } from '@/src/ui/notificationsInbox';

export default function SettingsStackLayout() {
  return (
    <Stack
      screenOptions={{
        header: ({ options, back, navigation }) => (
          <TopBar
            mode="page"
            title={typeof options.title === 'string' ? options.title : ''}
            showBack
            showBag={false}
            onBack={() => navigation.goBack()}
          />
        ),
      }}
    >
      <Stack.Screen name="token-admin" options={{title:"Token administration"}} />
      <Stack.Screen name="index" options={{ title: SETTINGS_COPY.title }} />
      <Stack.Screen name="edit-profile" options={{ title: SETTINGS_COPY.editProfile }} />
      <Stack.Screen name="creator-onboarding" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="notifications" options={{ title: NOTIFICATIONS_COPY.prefsTitle }} />
      <Stack.Screen name="blocked-accounts" options={{ title: 'Blocked accounts' }} />
      <Stack.Screen name="account-deletion" options={{ title: 'Account deletion' }} />
      <Stack.Screen name="data-preferences" options={{ title: 'Privacy & data' }} />
      <Stack.Screen name="privacy" options={{ title: SETTINGS_COPY.privacy }} />
      <Stack.Screen name="terms" options={{ title: 'Terms of service' }} />
    </Stack>
  );
}
