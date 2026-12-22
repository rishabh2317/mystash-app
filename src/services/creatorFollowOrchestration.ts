import { createContext, createElement, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { buildFollowCreatorLoginHref } from '@/src/navigation/authIntent';
import { maybePromptForPush } from '@/src/notifications/permissionPrompt';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { followCreator, isFollowingCreator, unfollowCreator } from './engagementApi';
import { EngagementStore } from './engagementStore';

const FollowContext = createContext<EngagementStore | null>(null);

export function CreatorFollowProvider({children}: {children: ReactNode}) {
  const owner = useAuth().user?.id;
  const store = useMemo(() => owner ? new EngagementStore(owner, {
    read: id => isFollowingCreator(id, owner),
    write: (id, next) => next ? followCreator(id, undefined, owner) : unfollowCreator(id, undefined, owner),
    activated: () => { void maybePromptForPush('first_follow'); },
    failed: error => Alert.alert('Follow', error instanceof Error ? error.message : 'Could not update follow.'),
  }) : null, [owner]);
  return createElement(FollowContext.Provider, {value: store}, children);
}

export function useFollowStore() { return useContext(FollowContext); }

const guest = {active: false, pending: false, delta: 0};
export function useCreatorFollowHandler({creatorId, username, isSelf}: {
  creatorId: string; username: string; isSelf: boolean;
}) {
  const store = useFollowStore();
  const router = useRouter();
  const self = isSelf || store?.owner === creatorId;
  const active = creatorId && !self ? store : null;
  const snapshot = useSyncExternalStore(
    useCallback(listener => active?.subscribe(creatorId, listener) ?? (() => {}), [active, creatorId]),
    () => active?.snapshot(creatorId) ?? guest,
    () => guest,
  );
  useFocusEffect(useCallback(() => { void active?.refresh(creatorId); }, [active, creatorId]));

  const onFollowPress = useCallback(async () => {
    if (self || !creatorId) return;
    if (active) return active.toggle(creatorId);
    const href = buildFollowCreatorLoginHref({creatorId, username});
    if (href) router.push(href);
    else Alert.alert('Unavailable', 'Could not start follow.');
  }, [active, self, creatorId, username, router]);

  return {isFollowing: snapshot.active, followPending: snapshot.pending,
    followerDelta: snapshot.delta, onFollowPress, self};
}
