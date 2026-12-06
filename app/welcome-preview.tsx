import { useAuth } from '@/contexts/AuthContext';
import { welcomeDestination } from '@/components/welcome/destination';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Redirect, Stack, useRouter } from 'expo-router';
import { seenKey } from '@/components/welcome/FirstLaunch';
import { Welcome } from '@/components/welcome/Welcome';

// Repeatable Expo Go design preview, even after the real welcome has been dismissed.
export default function WelcomePreview() {
  const router = useRouter();
  const { user } = useAuth();
  if (!__DEV__) return <Redirect href="/" />;
  return <><Stack.Screen options={{ headerShown: false }} /><Welcome onFinish={async destination => {
    try { await AsyncStorage.setItem(seenKey, '1'); } catch { /* Storage may be unavailable on the testing device. */ }
    router.replace(welcomeDestination(destination, Boolean(user)));
  }} /></>;
}
