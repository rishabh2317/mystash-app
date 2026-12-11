import type { createFindClient, FindCounts, FindItem } from '../services/findClient';
import { receivedFindItem, type FindReceipt } from '../services/findActivityEvents';

type Api = Pick<ReturnType<typeof createFindClient>, 'list'>;
type Timers = { schedule(fn: () => void, ms: number): unknown; cancel(handle: unknown): void };
export type FindActivityState = {
  owner: string | null;
  items: FindItem[];
  counts: FindCounts | null;
  loaded: boolean;
  refreshing: boolean;
  error: string | null;
};

export function selectFindActivityCards(items: readonly FindItem[]): FindItem[] {
  const unique = [...new Map(items.map(item => [item.id, item])).values()];
  const newest = (a: FindItem, b: FindItem) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  return [
    ...unique.filter(item => item.outcome.category === 'processing').sort(newest),
    ...unique.filter(item => item.outcome.category === 'completed').sort(newest),
  ].slice(0, 3);
}

const empty = (owner: string | null): FindActivityState => ({
  owner, items: [], counts: null, loaded: false, refreshing: false, error: null,
});

/** A bounded dashboard snapshot, independent of paginated history and its filters. */
export function createFindActivityController(api: Api, timers: Timers) {
  let state = empty(null), active = false, epoch = 0, busy = false, queued = false;
  let timer: unknown = null;
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<FindActivityState>) => {
    state = {...state, ...patch};
    listeners.forEach(listener => listener());
  };
  const clearTimer = () => { if (timer !== null) timers.cancel(timer); timer = null; };
  const current = (token: number) => active && token === epoch && Boolean(state.owner);
  const invalidate = () => { epoch++; busy = false; queued = false; clearTimer(); };

  async function refresh() {
    if (!active || !state.owner) return;
    if (busy) { queued = true; return; }
    busy = true;
    clearTimer();
    const token = epoch, owner = state.owner;
    publish({refreshing: state.loaded});
    try {
      const processing = await api.list({filter: 'processing', limit: 3});
      if (!current(token)) return;
      if (processing.ownerId !== owner) throw new Error('Activity owner changed');
      // Read completed second: a Find completing between reads replaces its
      // processing snapshot, and duplicates consume only one dashboard slot.
      const completed = await api.list({filter: 'completed', limit: 3});
      if (!current(token)) return;
      if (completed.ownerId !== owner) throw new Error('Activity owner changed');
      publish({
        items: selectFindActivityCards([...processing.items, ...completed.items]),
        counts: completed.counts, loaded: true, error: null,
      });
    } catch {
      if (current(token)) publish({loaded: true, error: 'Couldn’t refresh your activity. Pull to refresh or try again.'});
    } finally {
      if (current(token)) {
        busy = false;
        publish({refreshing: false});
        if (queued) { queued = false; void refresh(); }
        else timer = timers.schedule(() => { timer = null; void refresh(); },
          state.items.some(item => item.outcome.category === 'processing') || state.error ? 3000 : 20000);
      }
    }
  }
  return {
    getState: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    configure(owner: string | null) {
      if (state.owner === owner) return;
      invalidate();
      state = empty(owner);
      publish({});
      if (active) void refresh();
    },
    setActive(value: boolean) {
      if (active === value) return;
      active = value;
      invalidate();
      publish({refreshing: false});
      if (active) void refresh();
    },
    received(receipt: FindReceipt) {
      if (!active || receipt.owner !== state.owner) return;
      invalidate();
      if (receipt.created && !state.items.some(item => item.id === receipt.id)) {
        publish({items: selectFindActivityCards([...state.items, receivedFindItem(receipt)])});
      }
      // A duplicate receipt has no known state; refresh its real server status.
      void refresh();
    },
    refresh,
  };
}
