import type { FindDetail, FindProduct, PrivateFinding } from '@/backend/src/user-import/find/contract';
import type { createFindClient } from '@/src/services/findClient';
import { safeFindUrl } from './find';

type Listing = NonNullable<FindProduct['listingActions']>[number];
export type SavedShopping =
  | { kind: 'listings'; importId: string; listings: Listing[] }
  | { kind: 'search' | 'store'; verifiedExact?: boolean; label: string; url: string };

export type SavedSource = Pick<FindDetail, 'id' | 'title' | 'sourceType' | 'thumbnailUrl'>;

export async function savedFindShopping(
  item: PrivateFinding,
  api: Pick<ReturnType<typeof createFindClient>, 'detail' | 'findingShopping'>,
  onSource?: (source: SavedSource) => void,
): Promise<SavedShopping> {
  if (item.importId) {
    const detail = await api.detail(item.importId).catch(() => null);
    const product =
      detail?.id === item.importId ? detail.products.find((row) => row.id === item.id) : undefined;
    if (product && detail && detail.id === item.importId) {
      const { id, title, sourceType, thumbnailUrl } = detail;
      onSource?.({ id, title, sourceType, thumbnailUrl });
    }
    if (product?.listingActions?.length)
      return { kind: 'listings', importId: item.importId, listings: product.listingActions };
    const discovery = product?.discovery;
    const url = safeFindUrl(discovery?.url);
    if (discovery && url) return { kind: 'search', label: discovery.label, url };
  }
  // Saved findings remain accessible after the source is removed from history.
  const saved = await api.findingShopping(item.id);
  const url = safeFindUrl(saved.url);
  if (!url) throw new Error('Shopping destination unavailable');
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^www\./, '');
  if (host === 'google.com' && parsed.pathname === '/search')
    return { kind: 'search', label: 'Search Google', url };
  return { kind: 'store', label: host, url, verifiedExact: saved.listings?.find(row => row.url === url)?.verifiedExact };
}
