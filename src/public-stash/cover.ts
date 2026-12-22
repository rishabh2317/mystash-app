import type { StashPage } from '@/src/services/publicStashApi';
import { publicImageUrl } from '../../backend/src/public-stash/publicMedia';

// Only the current page can supply cover art. Place photos stay with their required credits.
export function stashCoverImages(page: Pick<StashPage, 'tab' | 'items'>): string[] {
  const images = new Set<string>();
  if (page.tab === 'products') {
    for (const item of page.items) {
      const uri = publicImageUrl(item.image);
      if (uri) images.add(uri);
      if (images.size === 4) break;
    }
  }
  return [...images];
}

export function stashCountsLabel({ products, places }: StashPage['counts']) {
  return `${products} ${products === 1 ? 'product' : 'products'} · ${places} ${places === 1 ? 'place' : 'places'}`;
}

// Stable shuffle for each public link. No user information or persistent state required.
export function coverArtOrder<T>(pool: readonly T[], publicId: string): T[] {
  const result = [...pool];
  let seed = 17;
  for (const char of publicId) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  for (let i = result.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((seed / 4294967296) * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
