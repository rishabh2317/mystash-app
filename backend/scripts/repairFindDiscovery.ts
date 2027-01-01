/** Repair previously excluded branded model codes on specified video sources.
 * Dry run unless --apply is explicit. No reprocessing, reclassification or new offers. */
import { createSupabaseAdmin } from '../src/supabase';
import { meaningfulDiscoveryDescription } from '../src/shopping/discoveryDestination';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const ids = [...new Set(args.filter((arg) => arg !== '--apply'))];
  if (
    !ids.length ||
    ids.length > 100 ||
    ids.some((id) => !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
  )
    throw Error('Supply 1–100 video content source UUIDs');
  const db = createSupabaseAdmin();
  let eligible = 0,
    changed = 0,
    stale = 0;
  for (const id of ids) {
    const { data: rows, error } = await db
      .from('content_source_products')
      .select('id,name,brand,evidence,identity_revision,updated_at,content_sources!inner(media_kind)')
      .eq('content_source_id', id)
      .eq('content_sources.media_kind', 'VIDEO')
      .is('catalog_product_id', null)
      .is('discovered_product_id', null)
      .eq('evidence->>discoveryEligible', 'false');
    if (error) throw Error(error.message);
    for (const row of rows ?? []) {
      if (row.evidence?.discoveryEligible !== false || !meaningfulDiscoveryDescription(row.name, row.brand))
        continue;
      eligible++;
      if (!apply) continue;
      const { data, error } = await db
        .from('content_source_products')
        .update({ evidence: { ...row.evidence, discoveryEligible: true } })
        .eq('id', row.id)
        .eq('updated_at', row.updated_at)
        .eq('identity_revision', row.identity_revision)
        .is('catalog_product_id', null)
        .is('discovered_product_id', null)
        .eq('evidence->>discoveryEligible', 'false')
        .select('id');
      if (error) throw Error(error.message);
      if (data?.length) changed++;
      else stale++;
    }
  }
  console.log(JSON.stringify({ sources: ids.length, apply, eligible, changed, stale }));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
