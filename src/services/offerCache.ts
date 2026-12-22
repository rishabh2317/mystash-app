/** Memory only. One account/country generation at a time, never a persisted redirect. */
export function createOfferCache<T>(ttlMs = 30_000, capacity = 64, now = Date.now) {
  type Entry = { value: T; expires: number };
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<T>>();
  let scope: string | undefined;
  function select(next: string) {
    if (scope === next) return;
    scope = next;
    entries.clear();
    pending.clear();
  }
  function peek(next: string, id: string) {
    select(next);
    const entry = entries.get(id);
    if (!entry) return;
    if (entry.expires > now()) return entry.value;
    entries.delete(id);
  }
  function put(next: string, id: string, value: T) {
    select(next);
    entries.delete(id);
    if (entries.size >= capacity) entries.delete(entries.keys().next().value!);
    entries.set(id, { value, expires: now() + ttlMs });
  }
  function load(next: string, id: string, fetch: () => Promise<T>, cacheable: (value: T) => boolean) {
    const hit = peek(next, id);
    if (hit !== undefined) return Promise.resolve(hit);
    const current = pending.get(id);
    if (current) return current;
    const request = fetch()
      .then((value) => {
        if (pending.get(id) === request && cacheable(value)) put(next, id, value);
        return value;
      })
      .finally(() => {
        if (pending.get(id) === request) pending.delete(id);
      });
    pending.set(id, request);
    return request;
  }
  return {
    peek,
    put,
    load,
    remove(id: string) {
      pending.delete(id);
      entries.delete(id);
    },
  };
}
