import type { SupabaseClient } from '@supabase/supabase-js';
import { publicImageUrl } from '../public-stash/publicMedia';
import { assessMerchantIdentity } from '../product-intelligence/verification/merchantEvidence';
import { productPhotoUrl } from './productPhoto';

export type PhotoRequest = {
  id: string; title: string; imageUrl: string | null; identityKey?: string | null; exact?: boolean;
  discoverySeed?: { brand?: string; model?: string }; brand?: string | null;
};
type PhotoRow = { name: string; brand: string; model: string; image_url: string; hero: {source?:string;value?:string} | null };

function reference(row: PhotoRequest) {
  const brand = (row.discoverySeed?.brand ?? row.brand)?.trim();
  if (!brand || brand.length > 80 || row.exact || row.identityKey) return null;
  // Saved private snapshots expose the branded title but may omit the model field.
  const prefix = brand + ' ';
  const model = (row.discoverySeed?.model ?? (!row.discoverySeed && row.title.toLowerCase().startsWith(prefix.toLowerCase())
    ? row.title.slice(prefix.length) : '')).trim();
  if (model.length < 3 || model.length > 100 || !/\p{L}/u.test(model) || !/\d|\s|-/u.test(model)) return null;
  return {brand, model, name:row.title};
}

// Only exact brand/model catalogue references can illustrate an unconfirmed finding.
// They remain explicitly labelled, and cannot bind products or create offers.
export async function modelPhotos(db: SupabaseClient, rows: PhotoRequest[]): Promise<Map<string,string>> {
  const photos = new Map<string,string>();
  const requests = rows.flatMap(row => {
    const expected = reference(row);
    return expected ? [{id:row.id, expected}] : [];
  }).slice(0, 24);
  if (!requests.length) return photos;
  try {
    // Existing (brand, model) index. One batched, optional read, never in the worker.
    const {data,error} = await db.from('catalog_products')
      .select('name,brand,model,image_url,hero:metadata->field_provenance->heroImage')
      .eq('status','ACTIVE').eq('verification_status','VERIFIED')
      .in('brand',[...new Set(requests.map(r=>r.expected.brand))])
      .in('model',[...new Set(requests.map(r=>r.expected.model))])
      .not('image_url','is',null).order('id').limit(48).abortSignal(AbortSignal.timeout(450));
    if (error || !data) return photos;
    for (const {id,expected} of requests) {
      for (const row of data as unknown as PhotoRow[]) {
        if (row.brand !== expected.brand || row.model !== expected.model ||
            row.hero?.source !== 'merchant' || row.hero.value !== row.image_url) continue;
        const uri = publicImageUrl(row.image_url);
        if (!uri || !assessMerchantIdentity(expected,{title:row.name,brand:row.brand,model:row.model}).ok) continue;
        photos.set(id,productPhotoUrl(uri));
        break;
      }
    }
  } catch { /* A photo lookup must never block the owner's results on failure. */ }
  return photos;
}
