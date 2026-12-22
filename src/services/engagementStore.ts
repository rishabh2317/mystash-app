type Status = boolean | {active: boolean; count: number};
type Transport = {
  read(id: string): Promise<Status>;
  write(id: string, active: boolean, context?: string): Promise<void | number>;
  failed(error: unknown): void;
  activated?(): void;
};

type Snapshot = Readonly<{active: boolean | undefined; pending: boolean; delta: number; count?: number}>;
const initial: Snapshot = {active: undefined, pending: true, delta: 0};

type Entry = {
  snapshot: Snapshot;
  confirmed?: boolean;
  count?: number;
  context?: string;
  updated: number;
  revision: number;
  read?: Promise<void>;
  write?: Promise<void>;
  listeners: Set<() => void>;
};

// One instance per authenticated session. Requests outlive individual cards,
// so remounts, recycled rows and other screens all see the same latest intent.
export class EngagementStore {
  private entries = new Map<string, Entry>();
  private changes = new Set<(id: string, active: boolean | undefined) => void>();
  private revision = 0;

  constructor(readonly owner: string, private api: Transport) {}

  private entry(id: string): Entry {
    const existing = this.entries.get(id);
    if (existing) return existing;
    if (this.entries.size >= 256) {
      for (const [key, entry] of this.entries) {
        if (!entry.listeners.size && !entry.write && !entry.read) {
          this.entries.delete(key);
          break;
        }
      }
    }
    const entry: Entry = {snapshot: initial, listeners: new Set(), revision: 0, updated: 0};
    this.entries.set(id, entry);
    return entry;
  }

  snapshot(id: string) { return this.entries.get(id)?.snapshot ?? initial; }

  // Server collection aggregates exclude optimistic changes still in flight.
  confirmedDelta(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return 0;
    const {delta, active} = entry.snapshot;
    if (entry.confirmed === undefined || active === undefined) return delta;
    return delta - Number(active) + Number(entry.confirmed);
  }

  subscribe(id: string, listener: () => void) {
    const entry = this.entry(id);
    entry.listeners.add(listener);
    return () => { entry.listeners.delete(listener); };
  }

  onMembershipChange(listener: (id: string, active: boolean | undefined) => void) {
    this.changes.add(listener);
    return () => { this.changes.delete(listener); };
  }

  private publish(entry: Entry, active: boolean | undefined, pending: boolean) {
    const previous = entry.snapshot;
    const delta = previous.delta + (previous.active == null || active == null
      ? 0 : Number(active) - Number(previous.active));
    entry.snapshot = {active, pending, delta, ...(entry.count === undefined ? {} : {
      count: Math.max(0, entry.count + Number(!!active) - Number(!!entry.confirmed)),
    })};
    entry.revision = ++this.revision;
    entry.listeners.forEach(notify => notify());
  }

  private confirm(entry: Entry, status: Status) {
    const active = typeof status === 'boolean' ? status : status.active;
    if (typeof status !== 'boolean') entry.count = status.count;
    entry.confirmed = active;
    entry.updated = Date.now();
    this.publish(entry, active, false);
  }

  // A paginated list proves presence only. Absence on one page proves nothing.
  get version() { return this.revision; }
  // A discovery response explicitly reports both states. Ignore stale reads
  // if an optimistic write or a more recent confirmation superseded it.
  seedMembership(id: string, active: boolean, started: number) {
    const entry = this.entry(id);
    if (!entry.write && entry.revision <= started) this.confirm(entry, active);
  }

  seedActive(ids: string[], started: number) {
    for (const id of ids) {
      const entry = this.entry(id);
      if (entry.write || entry.revision > started) continue;
      this.confirm(entry, true);
    }
  }

  refresh(id: string): Promise<void> {
    const entry = this.entry(id);
    if (entry.write) return entry.write;
    if (entry.read) return entry.read;
    if (entry.updated && Date.now() - entry.updated < 15000) return Promise.resolve();
    if (entry.confirmed === undefined) this.publish(entry, undefined, true);
    const revision = entry.revision;
    const read = this.api.read(id).then(value => {
      if (entry.revision === revision) this.confirm(entry, value);
    }).catch(() => {
      // Unknown and unavailable are distinct from a confirmed negative.
      if (entry.revision === revision) this.publish(entry, entry.confirmed, false);
    }).finally(() => { if (entry.read === read) entry.read = undefined; });
    entry.read = read;
    return read;
  }

  toggle(id: string) {
    const current = this.snapshot(id).active;
    return current === undefined ? this.refresh(id) : this.set(id, !current);
  }

  set(id: string, desired: boolean, context?: string): Promise<void> {
    if (!id || id === this.owner) return Promise.resolve();
    const entry = this.entry(id);
    if (entry.snapshot.active === desired && entry.write) return entry.write;
    entry.context = context;
    this.publish(entry, desired, true);
    if (!entry.write) {
      entry.write = Promise.resolve().then(() => this.drain(id, entry));
    }
    return entry.write;
  }

  private async drain(id: string, entry: Entry) {
    if (this.entries.get(id) !== entry) return;
    const before = entry.confirmed;
    // Opposing taps in the same turn can cancel before a request leaves.
    if (entry.snapshot.active === before) {
      entry.write = undefined;
      this.publish(entry, before, false);
      return;
    }
    while (true) {
      const target = entry.snapshot.active!;
      const revision = entry.revision;
      try {
        const count = await this.api.write(id, target, entry.context);
        if (this.entries.get(id) !== entry) return;
        entry.confirmed = target;
        if (typeof count === 'number') entry.count = count;
      } catch (error) {
        // A lost response can follow a committed write. Reconcile, but a tap
        // during this read still wins over both the failure and its response.
        if (this.entries.get(id) !== entry) return;
        const status = await this.api.read(id).catch(() => undefined);
        const actual = typeof status === 'object' ? status.active : status;
        if (this.entries.get(id) !== entry) return;
        if (typeof status === 'object') entry.count = status.count;
        if (actual !== undefined) entry.confirmed = actual;
        if (actual !== entry.snapshot.active && entry.revision !== revision) continue;
        if (actual !== target && entry.revision === revision) this.api.failed(error);
        if (actual === undefined) entry.updated = 0;
        else entry.updated = Date.now();
        break;
      }
      if (entry.snapshot.active === target) {
        entry.updated = Date.now();
        break;
      }
    }
    entry.write = undefined;
    this.publish(entry, entry.confirmed, false);
    if (entry.confirmed && !before) this.api.activated?.();
    this.changes.forEach(notify => notify(id, entry.confirmed));
  }

  blocked(id: string) {
    const previous = this.entries.get(id);
    this.entries.delete(id);
    const entry = this.entry(id);
    if (previous) entry.listeners = previous.listeners;
    this.confirm(entry, false);
    this.changes.forEach(notify => notify(id, entry.confirmed));
  }
}
