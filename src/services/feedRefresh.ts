/** Bump when the home feed should refetch (e.g. after publish). Subscribers run on the JS thread. */
type ReloadReason = 'content' | 'visibility';
const listeners = new Set<(reason: ReloadReason) => void>();

export function requestFeedReload(reason: ReloadReason = 'content'): void {
  listeners.forEach((fn) => {
    try {
      fn(reason);
    } catch {
      /* ignore */
    }
  });
}

export function subscribeFeedReload(fn: (reason: ReloadReason) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
