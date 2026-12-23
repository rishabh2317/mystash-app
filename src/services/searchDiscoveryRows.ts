import { readFailure } from '../ui/apiFailure';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FEED_VIDEO_COLUMNS } from '../ui/feedQuery';

export async function searchDiscoveryRows(db: SupabaseClient, signal?: AbortSignal) {
  const tags =
    'id,video_id,sort_order,catalog_product_id,name,price,image,provider,catalog_products(id,name,price,image_url,merchant)';
  const query = db
    .from('videos')
    .select(FEED_VIDEO_COLUMNS + ',video_products(' + tags + ')')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(24)
    .order('sort_order', { referencedTable: 'video_products' })
    .order('id', { referencedTable: 'video_products' })
    .limit(12, { referencedTable: 'video_products' });
  const { data, error, status } = await (signal ? query.abortSignal(signal) : query);
  if (error) {
    const failure = readFailure(status ? {status} : error, 'Discovery unavailable');
    throw Object.assign(new Error(failure.message), {status});
  }
  return data ?? [];
}
