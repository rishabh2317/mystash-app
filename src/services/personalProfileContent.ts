import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { mapAggregateToCollectionViewModel } from '@/src/mappers/collectionMapper';
import { CollectionApiError, fetchCollectionById } from '@/src/services/collectionApi';
import type { CollectionViewModel } from '@/src/types/collection';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { useCollectionEngagement } from './collectionEngagement';
import { discoverySummaries } from './discoveryBatch';
import { savedPage } from './engagementApi';

type Grid = {owner?: string; items: CollectionViewModel[]; loading: boolean; error?: string};
const empty: Grid = {items: [], loading: false};

async function hydrate(ids: string[], current: () => boolean, signal: AbortSignal) {
  const items: CollectionViewModel[] = [];
  for (let i = 0; i < ids.length && current(); i += 4) {
    const rows = await Promise.all(ids.slice(i, i + 4).map(async id => {
      try {
        return mapAggregateToCollectionViewModel(await fetchCollectionById(id,signal));
      } catch (error) {
        if (error instanceof CollectionApiError && [403, 404].includes(error.statusCode)) return null;
        throw error;
      }
    }));
    for (const row of rows) if (row) items.push(row);
  }
  return items;
}

export function useSavedCollections(enabled = true) {
  const {saves} = useCollectionEngagement();
  const [refresh, setRefresh] = useState(0);
  const [grid, setGrid] = useState<Grid>(empty);
  const more = useRef<((retry: boolean) => void) | null>(null);
  const loadMore = useCallback(() => more.current?.(false), []);
  const retry = useCallback(() => more.current?.(true), []);

  useFocusEffect(useCallback(() => {
    if (!enabled || !saves) {
      setGrid(empty);
      return;
    }
    const owner = saves.owner;
    const request = new AbortController();
    let current = true, busy = false, failed = false, first = true;
    let cursor: string | null = '';
    let buffer: string[] = [];
    const removed = new Set<string>();
    const load = async (retry: boolean) => {
      if (busy || (failed && !retry) || (!buffer.length && cursor === null)) return;
      busy = true;
      setGrid(prev => ({owner, items: prev.owner === owner ? prev.items : [], loading: true}));
      try {
        while (current) {
          if (!buffer.length && cursor !== null) {
            const version = saves.version;
            const page = await savedPage(owner, cursor);
            if (!current) return;
            if (cursor === page.next) throw Error('Saved pagination did not advance');
            saves.seedActive(page.ids, version);
            cursor = page.next;
            buffer = page.ids;
          }
          const ids = buffer.slice(0, 20);
          const eligible = ids.filter(id => !removed.has(id));
          const batch = eligible.length ? await discoverySummaries(owner,eligible,[],request.signal) : null;
          const rows = batch?.collections ?? await hydrate(eligible, () => current,request.signal);
          if (!current) return;
          buffer = buffer.slice(ids.length);
          const visible = rows.filter(row => !removed.has(row.collectionId));
          if (!visible.length && (buffer.length || cursor !== null)) continue;
          const replace = first;
          setGrid(prev => {
            const items = replace ? [] : prev.items;
            const seen = new Set(items.map(item => item.collectionId));
            return {owner, items: items.concat(visible.filter(row => !seen.has(row.collectionId))), loading:false};
          });
          first = failed = false;
          break;
        }
      } catch (error) {
        failed = true;
        if (current) setGrid(prev => ({...prev, loading:false, error: apiFailureMessage(error)}));
      } finally {
        busy = false;
      }
    };
    more.current = load;
    const unsubscribe = saves.onMembershipChange((id, active) => {
      // A save started on another route can finish after this grid focused.
      if (active === true) {
        setRefresh(version => version + 1);
      } else if (active === false) {
        removed.add(id);
        setGrid(prev => ({...prev, items: prev.items.filter(row => row.collectionId !== id)}));
      }
    });
    void load(false);
    return () => { current = false; request.abort(); more.current = null; unsubscribe(); };
  }, [enabled, saves, refresh]));
  return {...(grid.owner === saves?.owner && enabled ? grid : empty), loadMore, retry};
}
