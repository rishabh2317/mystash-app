import { createContext, createElement, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { EngagementStore } from './engagementStore';
import { reelLikeStatus, savedPage, setCollectionSaved } from './engagementApi';
import { savedMembership } from './savedMembership';

function createStores(owner: string | null) {
  const saves = owner ? new EngagementStore(owner, {
    read: savedMembership(ids => savedPage(owner, undefined, ids)),
    write: (id, next, creatorId) => setCollectionSaved(id, next, owner, creatorId),
    failed: error => Alert.alert('Save', error instanceof Error ? error.message : 'Could not update save.'),
  }) : null;
  const likes = new EngagementStore(owner ?? '', {
    read: id => reelLikeStatus(id, owner),
    write: async (id, next, surface) => (await reelLikeStatus(id, owner, next, surface)).count,
    failed: error => Alert.alert('Like Reel', error instanceof Error ? error.message : 'Could not update Like.'),
  });
  return {saves, likes};
}

const Context = createContext<ReturnType<typeof createStores> | null>(null);
export function CollectionEngagementProvider({children}: {children: ReactNode}) {
  const owner = useAuth().user?.id ?? null;
  const value = useMemo(() => createStores(owner), [owner]);
  return createElement(Context.Provider, {value}, children);
}

export function useCollectionEngagement() {
  const stores = useContext(Context);
  if (!stores) throw Error('Missing CollectionEngagementProvider');
  return stores;
}

const idle = {active:false, pending:false, delta:0, count:0};
export function useEngagementSnapshot(store: EngagementStore | null, id: string) {
  const current = id ? store : null;
  const snapshot = useSyncExternalStore(
    useCallback(listener => current?.subscribe(id, listener) ?? (() => {}), [current, id]),
    () => current?.snapshot(id) ?? idle,
    () => idle,
  );
  useFocusEffect(useCallback(() => { void current?.refresh(id); }, [current, id]));
  return snapshot;
}
