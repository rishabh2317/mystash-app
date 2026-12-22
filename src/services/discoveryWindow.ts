import type { DiscoverCreatorSuggestion } from '../ui/discoverCreators';

export function mergeCreators(previous: DiscoverCreatorSuggestion[], incoming: DiscoverCreatorSuggestion[]) {
  return [...new Map([...previous, ...incoming].map((row) => [row.creator.userId, row])).values()];
}

// Legacy transport only. Preserve feed ordering even if requests finish out of order.
export async function boundedMap<T, R>(
  items: T[],
  signal: AbortSignal,
  read: (item: T) => Promise<R>,
  progress?: (rows: R[]) => void,
) {
  let index = 0,
    ready = 0;
  const out: R[] = [];
  await Promise.all(
    Array.from({ length: Math.min(4, items.length) }, async () => {
      while (!signal.aborted && index < items.length) {
        const i = index++;
        out[i] = await read(items[i]);
        if (signal.aborted) return;
        if (i === ready) {
          while (ready in out) ready++;
          progress?.(out.slice(0, ready));
        }
      }
    }),
  );
  if (signal.aborted) throw Error('Cancelled');
  return out;
}
