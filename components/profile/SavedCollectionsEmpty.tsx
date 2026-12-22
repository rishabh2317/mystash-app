import React from 'react';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { IllustratedEmptyState } from '@/components/status/IllustratedEmptyState';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { EMPTY_STATES } from '@/src/ui/emptyStates';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

export function SavedCollectionsEmpty({availableHeight}: {availableHeight?: number}) {
  const router = useRouter();
  const t = useThemeTokens();
  return (
    <View style={{minHeight:availableHeight, justifyContent:'center', paddingHorizontal:t.space.md}}>
      <IllustratedEmptyState
        {...EMPTY_STATES.saved}
        title={PERSONAL_PROFILE_COPY.emptySaved}
        variant={availableHeight === undefined ? 'page' : 'card'}
        availableHeight={availableHeight}
        compact={availableHeight !== undefined && availableHeight < 360}
        onAction={() => router.navigate('/(tabs)/watch')}
      />
    </View>
  );
}
