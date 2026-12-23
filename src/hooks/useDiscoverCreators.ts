import { readFailure } from '@/src/ui/apiFailure';
import { useCallback, useEffect, useRef, useState } from 'react';

import { subscribeFeedReload } from '../services/feedRefresh';
import { useFollowStore } from '@/src/services/creatorFollowOrchestration';
import { loadDiscoverCreatorSuggestions } from '@/src/services/discoverCreatorsLoad';
import {
  DISCOVER_CREATORS_PROFILE_LIMIT,
  discoverCreatorsProfileSlice,
  type DiscoverCreatorSuggestion,
} from '@/src/ui/discoverCreators';

type Options = {
  enabled: boolean;
  excludeUserId?: string | null;
  excludeUsername?: string | null;
};

export function discoverCreatorsIdentityKey(
  excludeUserId?: string | null,
  excludeUsername?: string | null,
): string {
  return `${excludeUserId ?? ''}|${excludeUsername ?? ''}`;
}

/**
 * Profile Discover Creators load. Tied to the viewed identity, not Collection/Saved
 * (or Collections/Products) tab selection. Survives tab-keyed list remounts.
 */
export function useDiscoverCreators({ enabled, excludeUserId, excludeUsername }: Options) {
  const follows = useFollowStore();
  const identity =
    (follows?.owner ?? 'guest') + ':' + discoverCreatorsIdentityKey(excludeUserId, excludeUsername);
  const [items, setItems] = useState<DiscoverCreatorSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{identity: string; message: string} | null>(null);
  const requestIdRef = useRef(0);
  const loadedKeyRef = useRef<string | null>(null);

  const active = useRef<AbortController | null>(null);
  const load = useCallback(
    async (force: boolean) => {
      if (!enabled) return;
      if (!force && loadedKeyRef.current === identity) return;
      const requestId = ++requestIdRef.current;
      active.current?.abort();
      const request = new AbortController();
      active.current = request;
      setFailure(null);
      setLoading(true);
      try {
        const next = await loadDiscoverCreatorSuggestions({
          excludeUserId,
          excludeUsername,
          limit: DISCOVER_CREATORS_PROFILE_LIMIT,
          follows,
          signal: request.signal,
        });
        if (requestId !== requestIdRef.current) return;
        setItems(discoverCreatorsProfileSlice(next.items));
        loadedKeyRef.current = identity;
      } catch (error) {
        if (requestId !== requestIdRef.current || request.signal.aborted) return;
        const issue = readFailure(error, 'Couldn’t load creator suggestions.');
        if (!issue.retain) {
          loadedKeyRef.current = null;
          setItems([]);
        }
        setFailure({identity, message: issue.message});
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    },
    [enabled, excludeUserId, excludeUsername, identity, follows],
  );

  useEffect(() => {
    void load(false);
    const unsubscribe = subscribeFeedReload((reason) => {
      if (reason !== 'visibility') return;
      loadedKeyRef.current = null;
      setItems([]);
      void load(true);
    });
    return () => {
      unsubscribe();
      requestIdRef.current++;
      active.current?.abort();
    };
  }, [load]);

  const reload = useCallback(() => {
    void load(true);
  }, [load]);

  return { items: loadedKeyRef.current === identity ? items : [], loading, reload, error: failure?.identity === identity ? failure.message : null };
}
