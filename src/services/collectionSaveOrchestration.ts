import { useCallback } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useRouter } from 'expo-router';
import { buildSaveCollectionLoginHref } from '@/src/navigation/authIntent';
import { useCollectionEngagement, useEngagementSnapshot } from './collectionEngagement';

export function useCollectionSaveHandler({collectionId, creatorId}: {
  collectionId: string;
  creatorId?: string | null;
}) {
  const {saves} = useCollectionEngagement();
  const router = useRouter();
  const state = useEngagementSnapshot(saves, collectionId);
  const onSavePress = useCallback(async () => {
    if (!collectionId) return;
    if (!saves) {
      const href = buildSaveCollectionLoginHref({collectionId});
      if (href) router.push(href);
      else Alert.alert('Unavailable', 'Could not start save.');
      return;
    }
    return saves.set(collectionId, !saves.snapshot(collectionId).active, creatorId ?? undefined);
  }, [collectionId, creatorId, router, saves]);
  return {isSaved: !!state.active, savePending: state.pending, saveDelta: state.delta, onSavePress};
}
