import { createHash } from 'node:crypto';
import type { StashItem, StashPage } from './contracts';
import { StashError } from './contracts';

// A validator is never an access token. Compare only after a fresh, authorized
// read of the same ordered rows. Bound resume work to ten standard pages.
export const PAGE_SIZE = 20;
export const MAX_PAGES = 10;
export type Slice = { tag: string; items?: StashItem[] };
export type WindowResponse = Omit<StashPage, 'items' | 'counts'> & {
  counts?: StashPage['counts'];
  slices: Slice[];
};

export function validators(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (typeof raw !== 'string' || raw.length > MAX_PAGES * 44) throw new StashError(400, 'Invalid window');
  const tags = raw.split('.');
  if (tags.length > MAX_PAGES || tags.some((tag) => !/^[\w-]{43}$/.test(tag)))
    throw new StashError(400, 'Invalid window');
  return tags;
}

export function packWindow({ items, counts, ...meta }: StashPage, tags: string[]): WindowResponse {
  const slices: Slice[] = [];
  for (let i = 0; i < items.length; i += PAGE_SIZE) {
    const rows = items.slice(i, i + PAGE_SIZE);
    const tag = createHash('sha256').update(JSON.stringify(rows)).digest('base64url');
    slices.push(tags[slices.length] === tag ? { tag } : { tag, items: rows });
  }
  return { ...meta, ...(counts ? { counts } : {}), slices };
}
