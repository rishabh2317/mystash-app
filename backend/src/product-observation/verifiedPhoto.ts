import { canonicalizeProductUrl } from '../pipeline/urlCanonicalization';
import type { SupabaseClient } from '@supabase/supabase-js';
import { publicImageUrl } from '../public-stash/publicMedia';
import { verifiedExactMerchant } from '../product-intelligence/verification/merchantEvidence';
import { FIND_OFFER_POLICY, type MerchantAction } from './merchantActions';
import { productPhotoUrl } from './productPhoto';

// A public, unsigned merchant asset. Never strip a signature or an asset selector.
export function merchantPhoto(value: unknown): string | null {
  const safe = publicImageUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  if (
    url.port ||
    url.hash ||
    url.pathname === '/' ||
    url.hostname.endsWith('.supabase.co') ||
    /(?:^|[._/-])(?:placeholder|no[-_]?image|logo|sprite|favicon)(?:[._/-]|$)/i.test(url.pathname)
  )
    return null;
  for (const [key, v] of url.searchParams) {
    if (!/^(?:width|height|w|h|quality|q|v)$/.test(key) || !/^\d{1,13}$/.test(v)) return null;
  }
  return productPhotoUrl(safe);
}

type Card = {
  id: string;
  merchantProviders?: string[];
  imageUrl: string | null;
  listingActions?: { id: string; country: string; verifiedExact?: boolean }[];
};

// Only inspect current owner-visible actions. A retry can enrich a card after
// extraction, without mutating its identity or elevating a discovery to a match.
export async function verifiedOfferPhotos(db: SupabaseClient, rows: Card[], country?: string) {
  const photos = new Map<string, string>();
  if (!country) return photos;
  const eligible = new Map(
    rows
      .filter(
        (r) =>
          !r.imageUrl &&
          (r.listingActions?.some((a) => a.country === country && a.verifiedExact) ||
            r.merchantProviders?.length),
      )
      .slice(0, 100)
      .map((r) => [r.id, r]),
  );
  if (!eligible.size) return photos;
  const missing = new Map<string, { id: string; title: string }[]>();
  const deadline = AbortSignal.timeout(450);
  try {
    const { data, error } = await db
      .from('find_offer_decisions')
      .select('product_id,actions')
      .eq('country', country)
      .eq('policy', FIND_OFFER_POLICY)
      .eq('status', 'ready')
      .in('product_id', [...eligible.keys()])
      .abortSignal(deadline);
    if (error) return photos;
    for (const row of data ?? []) {
      const visible = eligible.get(row.product_id);
      if (!visible || !Array.isArray(row.actions)) continue;
      for (const a of row.actions as MerchantAction[]) {
        const allowed = visible.listingActions
          ? visible.listingActions.some((v) => v.id === a?.id && v.verifiedExact && v.country === country)
          : visible.merchantProviders?.includes(a?.merchant);
        if (
          !a?.verifiedExact ||
          !allowed ||
          !(Date.parse(a.expiresAt) > Date.now()) ||
          !verifiedExactMerchant(a.evidence) ||
          a.evidence.url !== a.url ||
          !publicImageUrl(a.url)
        )
          continue;
        const photo = merchantPhoto(a.evidence.page?.verifiedPagePhoto);
        if (photo) {
          photos.set(row.product_id, photo);
          break;
        }
        // Older exact decisions predate verifiedPagePhoto. Only reuse a recent
        // scrape of that identical URL and page title. Never call a merchant here.
        const title = a.evidence.page?.title;
        const url = canonicalizeProductUrl(a.url);
        if (title && url && url.length < 512)
          missing.set(url, [...(missing.get(url) ?? []), { id: row.product_id, title }]);
      }
    }
    const urls = [...missing.keys()]
      .filter((url) => missing.get(url)!.some((r) => !photos.has(r.id)))
      .slice(0, 12);
    if (urls.length && !deadline.aborted) {
      const { data: cached, error: failed } = await db
        .from('canonical_products')
        .select('canonical_url,image,sourceTitle:page_evidence->>name')
        .eq('extraction_source', 'scrape_currency_v2')
        .gte('last_extracted_at', new Date(Date.now() - 86400000).toISOString())
        .in('canonical_url', urls)
        .abortSignal(deadline);
      if (!failed)
        for (const row of cached ?? []) {
          const image = merchantPhoto(row.image);
          if (!image) continue;
          for (const target of missing.get(row.canonical_url) ?? []) {
            if (row.sourceTitle === target.title && !photos.has(target.id)) photos.set(target.id, image);
          }
        }
    }
  } catch {
    /* Optional read. Keep every original card. */
  }
  return photos;
}
