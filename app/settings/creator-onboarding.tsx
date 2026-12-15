import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { CreatorOnboardingPanel } from '@/components/creator/CreatorOnboardingPanel';
import { useAuth } from '@/contexts/AuthContext';
import { StatusBlock } from '@/components/status/StatusBlock';

export default function CreatorOnboardingScreen() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { user, loading } = useAuth();
  if (loading) return <StatusBlock kind="loading" message="Loading creator setup…" fill />;
  if (!user)
    return (
      <StatusBlock
        kind="empty"
        title="Sign in to set up your creator page"
        message="Use your Mystash account to continue."
        actionLabel="Go to Profile"
        onAction={() => router.replace('/(tabs)/profile')}
        fill
      />
    );
  return (
    <CreatorOnboardingPanel
      key={user.id}
      onStudio={() => router.replace('/(tabs)/create')}
      onExit={() =>
        from === 'studio'
          ? router.replace('/(tabs)/profile')
          : router.canGoBack()
            ? router.back()
            : router.replace('/settings')
      }
    />
  );
}
