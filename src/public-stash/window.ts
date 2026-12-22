import type { StashItem, StashPage } from '../../backend/src/public-stash/contracts';
import type { WindowResponse } from '../../backend/src/public-stash/window';

export type Snapshot = {
  page: StashPage;
  slices: { tag: string; items: StashItem[] }[];
};
export type Read = (path: string) => Promise<WindowResponse | StashPage>;

export function distinctItems(items: StashItem[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = (item.namespace ?? 'place') + ':' + item.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Snapshots live only in a mounted screen. Rebuild the entire loaded prefix
// from the server's current order before showing anything on return.
export async function readWindow(
  read: Read,
  id: string,
  tab: StashPage['tab'],
  preview: boolean,
  photos: boolean,
  previous?: Snapshot,
  cursor?: string,
  depth = 1,
): Promise<Snapshot> {
  if (cursor && (!previous || previous.page.nextCursor !== cursor)) throw Error('Stale cursor');
  const slices = cursor && previous ? previous.slices.slice() : [];
  let after = cursor,
    counts = cursor ? previous?.page.counts : undefined;
  const target = cursor ? slices.length + 1 : Math.max(depth, previous?.slices.length ?? 0);
  for (;;) {
    const cached = previous?.slices.slice(slices.length, slices.length + 10) ?? [];
    const query = new URLSearchParams({ tab, window: '1' });
    if (preview) query.set('preview', '1');
    if (photos && tab === 'places') query.set('photos', '1');
    if (after) query.set('cursor', after);
    if (cached.length && cached.every((row) => row.tag))
      query.set('known', cached.map((row) => row.tag).join('.'));
    const response = await read('/public-stashes/' + id + '?' + query.toString());
    if (response.publicId !== id || response.tab !== tab || response.schemaVersion !== 1)
      throw Error('Unexpected Stash response');
    counts = response.counts ?? counts;
    if (!counts) throw Error('Missing counts');
    // Older servers ignore window and return a standard authorized page.
    const incoming = 'slices' in response ? response.slices : [{ tag: '', items: response.items }];
    for (const [index, row] of incoming.entries()) {
      const items =
        row.items ?? (row.tag && cached[index]?.tag === row.tag ? cached[index].items : undefined);
      if (!items) throw Error('Unmatched window');
      slices.push({ tag: row.tag, items });
    }
    if (!response.nextCursor || slices.length >= target) {
      return {
        slices,
        page: {
          publicId: id,
          tab,
          schemaVersion: 1,
          curator: response.curator,
          counts,
          nextCursor: response.nextCursor,
          items: distinctItems(slices.flatMap((row) => row.items)),
        },
      };
    }
    if (!incoming.length || response.nextCursor === after) throw Error('Invalid pagination');
    after = response.nextCursor;
  }
}

export function retainOnFailure(cursor: string | undefined, status?: number) {
  return !!cursor && (status === undefined || status === 408 || status === 429 || status >= 500);
}
