import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { createOwnerReadFence } from '@/src/state/ownerReadFence';
import { useAuth } from '@/contexts/AuthContext';
import { notificationsEnabled } from '@/src/notifications/linking';
import { fetchUnreadCount, type UnreadCount } from '@/src/services/notificationsApi';
import { UNREAD_POLL_MS } from '@/src/ui/notificationsInbox';

type NotificationsContextValue = {
  enabled: boolean;
  unread: UnreadCount;
  refreshUnread: () => Promise<void>;
};

const ZERO: UnreadCount = { unread: 0, capped: false };

const NotificationsContext = createContext<NotificationsContextValue>({
  enabled: false,
  unread: ZERO,
  refreshUnread: async () => {},
});

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const enabled = notificationsEnabled();
  const userId = user?.id ?? null;
  const [snapshot, setSnapshot] = useState<{ owner: string; count: UnreadCount } | null>(null);
  const [fence] = useState(createOwnerReadFence);
  fence.configure(userId);
  const unread = snapshot?.owner === userId && snapshot ? snapshot.count : ZERO;
  const appState = useRef<AppStateStatus>(AppState.currentState);

  const refreshUnread = useCallback(async () => {
    if (!enabled || !userId || !fence.isOwner(userId)) return;
    const read = fence.begin();
    try {
      const next = await fetchUnreadCount(userId);
      if (fence.accepts(read)) setSnapshot({owner:userId,count:next});
    } catch {
      /* keep the last known count; the next poll retries */
    }
  }, [enabled, userId, fence]);

  // A different signed-in user must never see the previous user's count.
  useEffect(() => {
    setSnapshot(null);
    if (enabled && userId) void refreshUnread();
  }, [enabled, userId, refreshUnread]);

  useEffect(() => {
    if (!enabled || !userId) return undefined;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (!timer) timer = setInterval(() => void refreshUnread(), UNREAD_POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (appState.current === 'active') start();
    const sub = AppState.addEventListener('change', (next) => {
      const wasActive = appState.current === 'active';
      appState.current = next;
      if (next === 'active') {
        if (!wasActive) void refreshUnread();
        start();
      } else {
        stop();
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [enabled, userId, refreshUnread]);


  const value = useMemo(
    () => ({ enabled, unread: enabled && userId ? unread : ZERO, refreshUnread }),
    [enabled, userId, unread, refreshUnread],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotificationsContext(): NotificationsContextValue {
  return useContext(NotificationsContext);
}
