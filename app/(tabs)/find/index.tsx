import React from 'react';
import { Redirect, useLocalSearchParams, type Href } from 'expo-router';
import { FindScreen } from '@/components/find/FindScreen';
import { FIND_ROUTES } from '@/src/ui/find';

export default function FindHome() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  if (filter) return <Redirect href={{ pathname: FIND_ROUTES.history, params: { filter } } as Href} />;
  return <FindScreen />;
}
