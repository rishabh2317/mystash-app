import { AnalyticsHost } from '@/src/analytics/AnalyticsHost';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { Nunito_500Medium } from '@expo-google-fonts/nunito/500Medium';
import { Nunito_600SemiBold } from '@expo-google-fonts/nunito/600SemiBold';
import { Nunito_700Bold } from '@expo-google-fonts/nunito/700Bold';
import { Nunito_800ExtraBold } from '@expo-google-fonts/nunito/800ExtraBold';
import { Nunito_900Black } from '@expo-google-fonts/nunito/900Black';
import { APP_FONT } from '@/src/theme/appFont';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useMemo, type PropsWithChildren } from 'react';
import 'react-native-reanimated';

import { AppAlertHost } from '@/components/chrome/AppAlertHost';
import { FeedbackHost } from '@/components/chrome/FeedbackAnchor';
import { CollectionEngagementProvider } from '@/src/services/collectionEngagement';
import { CreatorFollowProvider } from '@/src/services/creatorFollowOrchestration';
import { AuthProvider } from '@/contexts/AuthContext';
import { CaptureDeliveryLifecycle } from '@/components/find/CaptureDeliveryLifecycle';
import { AuthRecoveryGate } from '@/src/auth/AuthRecoveryGate';
import { CartProvider } from '@/contexts/CartContext';
import { CommerceCountryProvider } from '@/contexts/CommerceCountryContext';
import { NotificationsProvider } from '@/contexts/NotificationsContext';
import { ThemeModeProvider, useThemeMode } from '@/contexts/ThemeContext';
import { FirstLaunchProvider } from '@/components/welcome/FirstLaunch';
import { StartupCover } from '@/components/welcome/StartupCover';
import { PushNotificationsHost } from '@/src/notifications/PushNotificationsHost';

export const unstable_settings = {
  anchor: '(tabs)',
};

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function AppNavigationTheme({ children }: PropsWithChildren) {
  const { isLight, tokens } = useThemeMode();
  const background = tokens.color.canvasSoft;
  const theme = useMemo(() => {
    const base = isLight ? DefaultTheme : DarkTheme;
    return { ...base, colors: { ...base.colors, background, card: background, text: tokens.color.text, primary: tokens.color.primary, border: tokens.color.border } };
  }, [isLight, background, tokens.color]);
  return <ThemeProvider value={theme}><StatusBar style={isLight ? 'dark' : 'light'} />{children}</ThemeProvider>;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [APP_FONT.regular]: Nunito_500Medium,
    [APP_FONT.medium]: Nunito_600SemiBold,
    [APP_FONT.semibold]: Nunito_700Bold,
    [APP_FONT.bold]: Nunito_800ExtraBold,
    [APP_FONT.extraBold]: Nunito_900Black,
  });

  return (
    <ThemeModeProvider>
      <AuthProvider>
        <CreatorFollowProvider>
        <CollectionEngagementProvider>
        <FirstLaunchProvider>
          <StartupCover fontsReady={fontsLoaded || Boolean(fontError)}>
            <CaptureDeliveryLifecycle />
            <AuthRecoveryGate />
            <AnalyticsHost />
            <NotificationsProvider>
              <CommerceCountryProvider>
                <CartProvider>
                  <FeedbackHost>
                    <AppNavigationTheme>
                      <Stack>
                        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                        <Stack.Screen name="auth" options={{ headerShown: false }} />
                        <Stack.Screen name="connected-accounts/callback" options={{ headerShown: false }} />
                        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
                        <Stack.Screen name="product-list/[id]" options={{ headerShown: false }} />
                        <Stack.Screen name="product/[productId]" options={({ route }) => ({
                          headerShown: false,
                          ...((route.params as { fromPublishedItems?: string } | undefined)?.fromPublishedItems === '1'
                            ? { animation: 'slide_from_bottom' as const } : {}),
                        })} />
                        <Stack.Screen name="stash/[publicId]" options={{ headerShown: false }} />
                        <Stack.Screen name="stash/saved-finds" options={{ headerShown: false }} />
                        <Stack.Screen name="stash/source/[sourceId]" options={{ headerShown: false }} />
                        <Stack.Screen name="stash/private-product/[productId]" options={{ headerShown: false }} />
                        <Stack.Screen name="merchant-browser" options={{ headerShown: false }} />
                        <Stack.Screen name="reel" options={{ headerShown: false }} />
                        <Stack.Screen name="cart" options={{ headerShown: false }} />
                        <Stack.Screen name="shares" options={{ headerShown: false }} />
                        <Stack.Screen name="import" options={{ headerShown: false }} />
                        <Stack.Screen name="analytics" options={{ headerShown: false }} />
                        <Stack.Screen name="token-activity" options={{ headerShown: false }} />
                        <Stack.Screen name="notifications" options={{ headerShown: false }} />
                        <Stack.Screen name="settings" options={{ headerShown: false }} />
                        <Stack.Screen name="profile" options={{ headerShown: false }} />
                        <Stack.Screen name="creator/[username]" options={{ headerShown: false }} />
                      </Stack>
                      <PushNotificationsHost />
                      <AppAlertHost />
                    </AppNavigationTheme>
                  </FeedbackHost>
                </CartProvider>
              </CommerceCountryProvider>
            </NotificationsProvider>
          </StartupCover>
        </FirstLaunchProvider>
        </CollectionEngagementProvider>
        </CreatorFollowProvider>
      </AuthProvider>
    </ThemeModeProvider>
  );
}
