import { CATALOG_IMAGE_PLACEHOLDER } from '../types/catalogProduct';
import { originalPhotoUrl, productPhotoUrl } from '../../backend/src/product-observation/productPhoto';
import { publicImageUrl } from '../../backend/src/public-stash/publicMedia';

/** At most three sequential decodes. Never prefetch an entire gallery. */
export function photoSources(primary?: string | null, gallery: readonly string[] = []) {
  const urls = new Set<string>();
  function add(raw?: string | null) {
    if (!raw || raw === CATALOG_IMAGE_PLACEHOLDER || !/^https?:\/\//i.test(raw)) return;
    const uri = productPhotoUrl(raw);
    urls.add(uri);
    const original = originalPhotoUrl(uri);
    if (original && urls.size < 3) urls.add(original);
  }
  add(primary);
  for (const entry of gallery) {
    if (urls.size >= 3) break;
    if (publicImageUrl(entry)) add(entry);
  }
  return [...urls];
}

// Expo has already decoded the response. Its reported dimensions are intrinsic pixels.
export function usablePhoto(source: {width:number;height:number}) {
  return Number.isFinite(source.width) && Number.isFinite(source.height) &&
    source.width >= 16 && source.height >= 16;
}
