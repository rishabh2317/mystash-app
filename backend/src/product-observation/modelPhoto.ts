import type { SupabaseClient } from '@supabase/supabase-js';
import { publicImageUrl } from '../public-stash/publicMedia';
import { assessMerchantIdentity } from '../product-intelligence/verification/merchantEvidence';
import { productPhotoUrl } from './productPhoto';

export type PhotoRequest = {
  id: string; title: string; imageUrl: string | null; identityKey?: string | null; exact?: boolean;
  discoverySeed?: { brand?: string; model?: string }; brand?: string | null;
};
type PhotoRow = { name: string; brand: string; model: string; image_url: string; hero: {source?:string;value?:string} | null };

export const photoKey = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[‐‑–—_-]+/g,' ').replace(/\s+/g,' ').trim();
function aliases(values:string[]) {
  const result = new Set(values);
  let bytes = encodeURIComponent([...result].join(',')).length;
  for(const value of values) {
    for(const alias of [photoKey(value),value.toUpperCase(),photoKey(value).replace(/\b\p{L}/gu,c=>c.toUpperCase()),value.replace(/-/g,' '),value.replace(/ /g,'-')]) {
      if(result.has(alias))continue;
      const size=encodeURIComponent(alias).length+3;
      if(bytes+size>3000)continue;
      bytes+=size;
      result.add(alias);
    }
  }
  return [...result];
}
export function photoReference(row: PhotoRequest) {
  const brand = (row.discoverySeed?.brand ?? row.brand)?.trim();
  if (!brand || brand.length > 80 || row.exact || row.identityKey) return null;
  // Saved private snapshots expose the branded title but may omit the model field.
  const prefix = brand + ' ';
  const model = (row.discoverySeed?.model ?? (row.title.toLowerCase().startsWith(prefix.toLowerCase())
    ? row.title.slice(prefix.length) : '')).trim();
  if (model.length < 3 || model.length > 100 || !/\p{L}/u.test(model) ||
      (!/\d|\s|-/u.test(model) && (!row.discoverySeed?.model || model.length<5 ||
        /^(?:watch(?:es)?|shirts?|shoes?|headphones|earbuds|phone|dress|classic|unknown|generic|wireless)$/i.test(model)))) return null;
  return {brand, model, name:row.title};
}

// Only exact brand/model catalogue references can illustrate an unconfirmed finding.
// They remain explicitly labelled, and cannot bind products or create offers.
export async function modelPhotos(db: SupabaseClient, rows: PhotoRequest[], misses=new Map<string,string>()): Promise<Map<string,string>> {
  const photos = new Map<string,string>();
  const requests = [...rows].sort((a,b)=>Number(!!a.imageUrl)-Number(!!b.imageUrl)).flatMap(row => {
    const expected = photoReference(row);
    if(!row.imageUrl)misses.set(row.id,expected?'no_verified_catalog_photo':row.identityKey?'no_bound_photo':'no_model_reference');
    return expected ? [{id:row.id, expected}] : [];
  }).slice(0, 32);
  if (!requests.length) return photos;
  try {
    // Existing (brand, model) index. One batched, optional read, never in the worker.
    const {data,error} = await db.from('catalog_products')
      .select('name,brand,model,image_url,hero:metadata->field_provenance->heroImage')
      .eq('status','ACTIVE').eq('verification_status','VERIFIED')
      .in('brand',aliases(requests.map(r=>r.expected.brand)))
      .in('model',aliases(requests.map(r=>r.expected.model)))
      .not('image_url','is',null).order('id').limit(48).abortSignal(AbortSignal.timeout(450));
    if (error || !data) {for(const r of requests)misses.set(r.id,'catalog_read_failed');return photos;}
    for (const {id,expected} of requests) {
      for (const row of data as unknown as PhotoRow[]) {
        if (!row.brand || !row.model || photoKey(row.brand) !== photoKey(expected.brand) || photoKey(row.model) !== photoKey(expected.model) ||
            row.hero?.source !== 'merchant' || row.hero.value !== row.image_url) continue;
        const uri = publicImageUrl(row.image_url);
        if (!uri || !assessMerchantIdentity(expected,{title:row.name,brand:row.brand,model:row.model}).ok) continue;
        photos.set(id,productPhotoUrl(uri));
        break;
      }
    }
  } catch {for(const r of requests)misses.set(r.id,'catalog_read_failed');}
  return photos;
}

// Only keys from the owner-authorized Find projection. Follow canonical enrichment
// without copying an image into a stale finding or making another merchant call.
export async function boundPhotos(db: SupabaseClient, rows: PhotoRequest[]) {
  const photos = new Map<string,string>();
  const missing = rows.filter(row => !row.imageUrl && /^[cd]:[a-f0-9-]{36}$/i.test(row.identityKey ?? '')).slice(0,100);
  await Promise.all((['c','d'] as const).map(async prefix => {
    const ids = [...new Set(missing.filter(row => row.identityKey!.startsWith(prefix+':')).map(row=>row.identityKey!.slice(2)))];
    if (!ids.length) return;
    try {
      const catalog = prefix==='c';
      const query = db.from(catalog?'catalog_products':'discovered_products').select('id,image_url').in('id',ids);
      const active = catalog ? query.eq('status','ACTIVE').eq('verification_status','VERIFIED')
        : query.eq('internal_status','ACTIVE').is('catalog_product_id',null);
      const {data,error} = await active.abortSignal(AbortSignal.timeout(450));
      if(error)return;
      for(const record of data??[]){
        const uri=publicImageUrl(record.image_url);
        if(uri && ids.includes(record.id))photos.set(prefix+':'+record.id,productPhotoUrl(uri));
      }
    } catch { /* Optional display enrichment. Keep the original finding. */ }
  }));
  return photos;
}
