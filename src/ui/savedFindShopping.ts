import type { FindProduct, PrivateFinding } from '@/backend/src/user-import/find/contract';
import type { createFindClient } from '@/src/services/findClient';
import { safeFindUrl } from './find';

type Listing = NonNullable<FindProduct['listingActions']>[number];
export type SavedShopping =
  | { kind: 'listings'; importId: string; listings: Listing[] }
  | { kind: 'search' | 'store'; label: string; url: string };

export async function savedFindShopping(item: PrivateFinding, api: Pick<ReturnType<typeof createFindClient>, 'detail' | 'findingShopping'>): Promise<SavedShopping> {
  if (item.importId) {
    const detail = await api.detail(item.importId).catch(() => null);
    const product = detail?.products.find(row => row.id === item.id);
    if (product?.listingActions?.length) return { kind: 'listings', importId: item.importId, listings: product.listingActions };
    const discovery = product?.discovery;
    const url = safeFindUrl(discovery?.url);
    if (discovery && url) return { kind: 'search', label: discovery.label, url };
  }
  // Saved findings remain accessible after the source is removed from history.
  const url = safeFindUrl((await api.findingShopping(item.id)).url);
  if (!url) throw new Error('Shopping destination unavailable');
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^www\./, '');
  if (host === 'google.com' && parsed.pathname === '/search') return { kind: 'search', label: 'Search Google', url };
  return { kind: 'store', label: host, url };
}
