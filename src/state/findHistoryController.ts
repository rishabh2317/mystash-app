import { readFailure } from '../ui/apiFailure';
import type { createFindClient, FindCounts, FindItem, FindSourceFilter } from '@/src/services/findClient';
import { findNeedsRefresh } from '@/src/services/findClient';
import { findHistoryMerge, type FindViewFilter } from '@/src/ui/find';

import { receivedFindItem, type FindReceipt } from '../services/findActivityEvents';

type Api = Pick<ReturnType<typeof createFindClient>, 'list' | 'batch' | 'refreshLoaded'>;
export type FindHistoryState = { owner: string | null; filter: FindViewFilter; source: FindSourceFilter; items: FindItem[]; counts: FindCounts | null;
  loaded: boolean; refreshing: boolean; loadingMore: boolean; cursor: string | null; error: string | null; moreError: string | null };
const empty = (owner: string | null, filter: FindViewFilter, source: FindSourceFilter = 'all'): FindHistoryState => ({ owner, filter, source, items: [], counts: null, loaded: false, refreshing: false, loadingMore: false, cursor: null, error: null, moreError: null });
/** One foreground reader. Cursor ownership and epochs fence filter, navigation and account races. */
export function createFindHistoryController(api: Api, timers: { schedule(fn: () => void, ms: number): unknown; cancel(handle: unknown): void }) {
  let state = empty(null, 'completed'), active = false, epoch = 0, revision = 0, busy = false, pageBusy = false, expanded = false;
  const maxCachedRows = 600;
  const windows = new Map<string, { state: FindHistoryState; expanded: boolean; offset: number; visibleIds: string[] }>();
  let offset = 0;
  let visibleIds: string[] = [];
  let queuedRefresh = false;
  let timer: unknown = null;
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<FindHistoryState>) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
  const clear = () => { if (timer !== null) timers.cancel(timer); timer = null; };
  const current = (token: number) => active && token === epoch && Boolean(state.owner);
  function failedRead(error: unknown, more = false) {
    const failure = readFailure(error, more ? 'Couldn’t load more Finds.' : 'Couldn’t refresh your Finds.');
    if (!failure.retain) {
      windows.clear();
      expanded = false;
      visibleIds = [];
      offset = 0;
      publish({ ...empty(state.owner, state.filter, state.source), loaded: true, error: failure.message });
    } else if (more) publish({ moreError: failure.message });
    else publish({ loaded: true, error: failure.message });
  }
  const arm = () => {
    clear();
    if (!active || !state.owner) return;
    const loadedWork = state.items.some(findNeedsRefresh), globalWork = (state.counts?.processing ?? 0)+(state.counts?.attention ?? 0)>0;
    if (loadedWork || globalWork || state.error) timer = timers.schedule(() => { timer = null; void refresh(false); }, loadedWork ? 5000 : 20000);
  };
  async function refresh(full = true, restoring = false) {
    if (!active || !state.owner) return;
    if (busy) { queuedRefresh = true; return; }
    busy = true; const token = epoch, owner = state.owner; revision++; pageBusy = false;
    clear(); publish({ refreshing: state.loaded, loadingMore: false });
    try {
      let updated = state.items, gone: string[] = [];
      if (expanded && updated.length && full) {
        const candidates = visibleIds.length ? visibleIds : (restoring ? updated.slice(0, 20) : updated).map(row => row.id);
        const rows: FindItem[] = [];
        for (let offset = 0; offset < candidates.length; offset += 100) {
          const result = await api.batch(candidates.slice(offset, offset+100), owner);
          if (!current(token)) return;
          rows.push(...result.items); gone.push(...result.unavailableIds);
        }
        updated = findHistoryMerge(updated, rows, gone, state.filter);
      } else if (expanded && updated.length) updated = await api.refreshLoaded(updated, owner);
      if (!current(token)) return;
      const head = await api.list({ filter: state.filter, source: state.source, limit: 20 });
      if (!current(token)) return;
      if (head.ownerId !== owner) throw new Error('History owner changed');
      const items = expanded ? findHistoryMerge(updated, head.items, gone.filter(id => !head.items.some(item => item.id === id)), state.filter) : head.items;
      publish({ items, counts: head.counts, cursor: expanded ? state.cursor : head.nextCursor, loaded: true, error: null });
    } catch (error) {
      if (current(token)) failedRead(error);
    } finally {
      if (current(token)) {
        busy = false;
        publish({ refreshing: false });
        if (queuedRefresh) {
          queuedRefresh = false;
          void refresh();
        } else arm();
      }
    }
  }
  return {
    getState: () => state,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    scrollOffset: () => offset,
    trackViewport(owner: string | null, filter: FindViewFilter, source: FindSourceFilter, y: number | null, ids?: string[]) {
      if (owner !== state.owner || filter !== state.filter || source !== state.source) return;
      if (y !== null) offset = Math.max(0, y);
      if (ids) visibleIds = ids.slice(0, 50);
    },
    configure(owner: string | null, filter: FindViewFilter, source: FindSourceFilter = 'all') {
      if (state.owner === owner && state.filter === filter && state.source === source) return;
      // Counts cover every status for one owner/source, so a status switch does
      // not invalidate them. Never carry them across accounts or source scopes.
      const counts = owner && state.owner === owner && state.source === source ? state.counts : null;
      if (owner !== state.owner) windows.clear();
      else if (owner && state.loaded && state.items.length <= maxCachedRows) {
        const key = state.source + '/' + state.filter;
        windows.delete(key);
        windows.set(key, { state, expanded, offset, visibleIds });
        let rows = [...windows.values()].reduce((sum, entry) => sum + entry.state.items.length, 0);
        for (const [oldest, entry] of windows) {
          if (windows.size <= 6 && rows <= maxCachedRows) break;
          windows.delete(oldest);
          rows -= entry.state.items.length;
        }
      } else windows.delete(state.source + '/' + state.filter);
      const saved = windows.get(source + '/' + filter);
      offset = saved?.offset ?? 0;
      visibleIds = saved?.visibleIds ?? [];
      epoch++; revision++; queuedRefresh = false; clear(); busy = false; pageBusy = false; expanded = false;
      expanded = saved?.expanded ?? false;
      state = { ...(saved?.state ?? empty(owner, filter, source)), counts: counts ?? saved?.state.counts ?? null,
        loadingMore: false, refreshing: false, moreError: null };
      publish({});
      if (active) void refresh(true, Boolean(saved));
    },
    setActive(value: boolean) {
      if (active === value) return;
      active = value; epoch++; revision++; queuedRefresh = false; busy = false; pageBusy = false; clear();
      publish({ refreshing: false, loadingMore: false });
      if (active) void refresh();
    },
    received(receipt: FindReceipt) {
      if (!active || receipt.owner !== state.owner) return;
      const item = receivedFindItem(receipt);
      if (receipt.created && (state.source === 'all' || state.source === item.sourceType) &&
          (state.filter === 'all' || state.filter === 'processing') && !state.items.some(row => row.id === item.id)) {
        // The in-flight head predates this receipt. Fence it before showing the new row.
        epoch++; revision++; busy = false; queuedRefresh = false; pageBusy = false;
        publish({ items: [item, ...state.items], loaded: true, error: null, loadingMore: false,
          counts: state.counts && { ...state.counts, all: state.counts.all + 1, processing: state.counts.processing + 1 } });
      }
      void refresh(false);
    },
    refresh,
    async loadMore() {
      if (!active || !state.owner || !state.cursor || busy || pageBusy) return;
      const token = epoch, read = revision, cursor = state.cursor, owner = state.owner;
      pageBusy = true; publish({ loadingMore: true, moreError: null });
      try {
        const page = await api.list({ filter: state.filter, source: state.source, cursor, limit: 20 });
        if (!current(token) || read !== revision) return;
        if (page.ownerId !== owner) throw new Error('History owner changed');
        expanded = true;
        publish({ items: findHistoryMerge(state.items, page.items, [], state.filter), counts: page.counts, cursor: page.nextCursor });
      } catch (error) { if (current(token) && read === revision) failedRead(error, true); }
      finally { if (current(token) && read === revision) { pageBusy = false; publish({ loadingMore: false }); arm(); } }
    },
  };
}
