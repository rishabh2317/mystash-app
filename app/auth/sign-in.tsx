import { AccountSkeleton } from '@/components/status/AccountSkeleton';
import { SafeAreaView } from 'react-native-safe-area-context';
import React from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { AccountEntry } from '@/components/profile/AccountEntry';
import { useAuth } from '@/contexts/AuthContext';
import { parseAuthIntent } from '@/src/navigation/authIntent';
import { FIND_ROUTES } from '@/src/ui/find';

export default function SignInScreen() {
  const params = useLocalSearchParams<{intent?: string; from?: string}>();
  const router = useRouter();
  const {user, loading, emailVerified, passwordRecoveryPending} = useAuth();
  const origin = params.from === 'stash' ? '/(tabs)/stash' : FIND_ROUTES.home;
  if (loading) return <SafeAreaView style={{flex: 1}}><AccountSkeleton form label="Preparing sign in" /></SafeAreaView>;
  if (user && passwordRecoveryPending) return <Redirect href="/auth/reset-password" />;
  if (user && emailVerified) {
    const intent = parseAuthIntent(params)?.intent;
    if (intent === 'FIND_CAMERA' || intent === 'FIND_PHOTO' || intent === 'FIND_LINK') {
      return <Redirect href={{pathname: FIND_ROUTES.capture, params: {
        start: intent === 'FIND_CAMERA' ? 'camera' : intent === 'FIND_PHOTO' ? 'photo' : 'link',
      }}} />;
    }
    return <Redirect href={FIND_ROUTES.home} />;
  }
  return <AccountEntry params={params} onBack={() => router.canGoBack() ? router.back() : router.replace(origin)} />;
}
