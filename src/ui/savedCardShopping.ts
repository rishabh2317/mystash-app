import type { SavedFindingDestinations } from '@/backend/src/user-import/find/contract';
import { safeFindUrl } from './find';

export function savedCardShopping(result: SavedFindingDestinations) {
  const seen = new Set<string>();
  const listings = result.listings.flatMap(listing => {
    const url = safeFindUrl(listing.url);
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ ...listing, url }];
  });
  if (listings.length > 1) return { kind: 'sheet', listings } as const;
  const url = listings[0]?.url ?? safeFindUrl(result.url);
  if (!url) throw new Error('Shopping destination unavailable');
  return { kind: 'direct', url } as const;
}
