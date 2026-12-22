import { useRouter, type Href } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { TopBar } from '@/components/chrome/TopBar';
import { SavedCollectionsEmpty } from '@/components/profile/SavedCollectionsEmpty';
import { PersonalCollectionList } from '@/components/profile/PersonalCollectionList';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useSavedCollections } from '@/src/services/personalProfileContent';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

export default function PersonalSavedScreen() {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const { user } = useAuth();
  const {items, loading, error, loadMore, retry} = useSavedCollections();

  return (
    <View style={{ flex: 1, backgroundColor: tokens.color.canvas }}>
      <TopBar mode="page" title={PERSONAL_PROFILE_COPY.saved} showBack showBag={false} />
      <PersonalCollectionList
        items={items}
        loading={loading}
        error={error}
        onRetry={retry}
        onEndReached={loadMore}
        loadingMore={loading && items.length > 0}
        empty={<SavedCollectionsEmpty />}
        variant="personal"
        onPress={(collection) =>
          router.push(collectionTilePressPath(collection.collectionId, {collections:items, source:{kind:'saved'},nextCursor:'',ownerId:user?.id}) as Href)
        }
      />
    </View>
  );
}
