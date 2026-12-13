import React from 'react';
import { View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useFirstLaunch } from '@/components/welcome/FirstLaunch';
import { Welcome } from '@/components/welcome/Welcome';
import { welcomeDestination } from '@/components/welcome/destination';
import { spaceInk } from '@/components/welcome/Scenes';
import { FIND_ROUTES } from '@/src/ui/find';

export default function AppEntry() {
  const { phase, finish } = useFirstLaunch();
  const { user, loading } = useAuth();
  const router = useRouter();
  if (loading || phase === 'checking') return <View style={{flex:1,backgroundColor:spaceInk}} />;
  if (!user && phase === 'welcome') return <Welcome onFinish={destination => {
    finish();
    router.replace(welcomeDestination(destination, false));
  }} />;
  return <Redirect href={FIND_ROUTES.home}/>;
}
