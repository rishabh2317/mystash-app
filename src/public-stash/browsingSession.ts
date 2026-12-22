import { retainOnFailure, type Snapshot } from './window';

type Tab = Snapshot['page']['tab'];
type Slot = {
  snapshot?: Snapshot;
  request?: AbortController;
  busy?: boolean;
  next?: string;
  error?: unknown;
};
type FetchPage = (
  tab: Tab,
  signal: AbortSignal,
  depth: number,
  previous?: Snapshot,
  cursor?: string,
) => Promise<Snapshot>;
const opposite = (tab: Tab) => (tab === 'products' ? 'places' : 'products');

// One instance per mounted route, viewer and preview mode. Never share
// published rows across focus boundaries. Only numeric scroll bookmarks survive.
export class BrowsingSession {
  private slots: Record<Tab, Slot> = { products: {}, places: {} };
  private positions = { products: { offset: 0, depth: 1 }, places: { offset: 0, depth: 1 } };
  private selected?: Tab;
  private listeners = new Set<() => void>();
  private version = 0;
  private warmed = false;
  private denied?: unknown;
  constructor(
    private fetchPage: FetchPage,
    private status: (error: unknown) => number | undefined,
  ) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  revision = () => this.version;
  private notify() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  clear(reset = false) {
    for (const slot of Object.values(this.slots)) slot.request?.abort();
    this.slots = { products: {}, places: {} };
    this.selected = undefined;
    this.denied = undefined;
    this.warmed = false;
    if (reset) this.positions = { products: { offset: 0, depth: 1 }, places: { offset: 0, depth: 1 } };
    this.notify();
  }

  saveOffset(tab: Tab, offset: number) {
    if (this.selected === tab && this.slots[tab].snapshot) this.positions[tab].offset = Math.max(0, offset);
  }

  view(tab: Tab) {
    const slot = this.slots[tab],
      other = this.slots[opposite(tab)].snapshot?.page;
    const page = slot.snapshot?.page;
    const error = this.denied ?? slot.error;
    const switching = !page && !!other && !error;
    return {
      page: switching ? other : page,
      other: page ? other : undefined,
      switching,
      busy: !!slot.busy || (!page && !error),
      error,
      otherRestore: this.positions[opposite(tab)].offset,
      restore: this.positions[switching ? opposite(tab) : tab].offset,
    };
  }

  select(tab: Tab) {
    this.selected = tab;
    if (!this.denied) void this.load(tab);
  }

  async load(tab: Tab, cursor?: string, manual = false) {
    if (!this.selected) return;
    const slot = this.slots[tab];
    if (cursor && cursor !== slot.snapshot?.page.nextCursor) return;
    if (slot.request) {
      if (cursor && !slot.busy) slot.next = cursor;
      return;
    }
    const controller = new AbortController();
    slot.request = controller;
    slot.busy = manual || !!cursor || !slot.snapshot;
    slot.error = undefined;
    this.denied = undefined;
    if (slot.busy) this.notify();
    try {
      const snapshot = await this.fetchPage(
        tab,
        controller.signal,
        this.positions[tab].depth,
        slot.snapshot,
        cursor,
      );
      if (controller.signal.aborted) return;
      slot.snapshot = snapshot;
      this.positions[tab].depth = Math.max(1, snapshot.slices.length);
      // A new count can reveal a removal even before the other tab refreshes.
      const alternate = opposite(tab);
      const peer = this.slots[alternate];
      if (
        !cursor &&
        peer.snapshot &&
        peer.snapshot.page.counts[alternate] !== snapshot.page.counts[alternate]
      ) {
        peer.request?.abort();
        this.slots[alternate] = {};
        this.positions[alternate] = { offset: 0, depth: 1 };
        if (this.selected === alternate) void this.load(alternate);
      }
      if (!this.warmed) {
        this.warmed = true;
        if (!peer.snapshot && !peer.request) void this.load(alternate);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = this.status(error);
      if (status === 401 || status === 403 || status === 404 || status === 409 || status === 410) {
        this.clear(true);
        this.denied = error;
        this.selected = tab;
        this.notify();
        return;
      }
      if (!retainOnFailure(cursor, status)) slot.snapshot = undefined;
      slot.error = error;
    } finally {
      if (!controller.signal.aborted) {
        slot.request = undefined;
        slot.busy = false;
        const next = slot.next;
        slot.next = undefined;
        this.notify();
        if (next && !slot.error && this.selected === tab && slot.snapshot?.page.nextCursor)
          void this.load(tab, slot.snapshot.page.nextCursor);
      }
    }
  }
}
