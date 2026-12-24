import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import PublicStashSignIn from '@/components/public-stash/PublicStashSignIn';

export default function SignIn() {
  const {collectionId} = useLocalSearchParams<{collectionId:string}>();
  return <PublicStashSignIn collectionId={collectionId} />;
}
