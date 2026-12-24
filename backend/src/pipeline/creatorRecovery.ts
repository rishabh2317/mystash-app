import type { SupabaseClient } from '@supabase/supabase-js';
import { validateCreatorDestination } from './safeHttp';
import { acquirePublicationLease } from '../publicationLease';
import { createSupabaseAdmin } from '../supabase';
import { getEnv } from '../env';
import { localEvent } from '../finops/meter';
import type { ManualIngestProductRow } from '../manualIngest';

export function creatorFailure(reason: string) {
  if (/HTTP 403/i.test(reason)) return 'blocked';
  if (/HTTP (404|410)/i.test(reason)) return 'gone';
  if (/HTTP 429|cooldown|too many/i.test(reason)) return 'limited';
  if (/timeout|timed out|aborted/i.test(reason)) return 'timeout';
  if (/HTTP 5\d\d|ECONN|socket/i.test(reason)) return 'transient';
  if (/empty|no product evidence|title_missing/i.test(reason)) return 'incomplete';
  return 'invalid';
}

export async function canCompleteManually(url: string, reason: string) {
  if (['gone', 'invalid'].includes(creatorFailure(reason))) return false;
  try {
    await validateCreatorDestination(url);
    return true;
  } catch {
    return false;
  }
}

export function creatorQuality(product: {
  name: string;
  price?: string | null;
  image?: string | null;
  creator_state?: string | null;
}) {
  if (!product.name.trim() || product.creator_state?.startsWith('pending_')) return 0;
  return 50 + (product.image ? 30 : 0) + (product.price && product.price !== '—' ? 20 : 0);
}

export async function scheduleCreatorRefresh(
  admin: SupabaseClient,
  ingestId: string,
  traceId: string,
  rows: ManualIngestProductRow[],
) {
  const retry = rows.filter((r) =>
    ['pending_timeout', 'pending_transient', 'pending_limited', 'stale'].includes(r.creator_state ?? ''),
  );
  if (!retry.length || !process.env.REDIS_URL) return;
  try {
    const { data } = await admin
      .from('ingest_draft_products')
      .select('id,creator_state')
      .eq('ingest_request_id', ingestId)
      .in(
        'external_id',
        retry.map((r) => r.external_id),
      );
    const { enqueueProductResolve } = await import('../product-intelligence/jobs/productResolveQueue');
    await Promise.all(
      (data ?? []).map((row) =>
        enqueueProductResolve({ draftId: row.id, ingestId, traceId, creatorRefresh: true }),
      ),
    );
  } catch {
    await localEvent('creator_retry_unavailable', { count: retry.length });
  }
}

function invalid(message: string): never {
  throw Object.assign(Error(message), { statusCode: 400 });
}
export function creatorCorrection(input: Record<string, unknown>) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 160 || /[\u0000-\u001f<>]/.test(name) || /^https?:/i.test(name))
    invalid('Enter a product name (2–160 characters).');
  const amount = String(input.price ?? '').trim();
  const currency = String(input.currency ?? '')
    .trim()
    .toUpperCase();
  if (
    amount &&
    (!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount) ||
      Number(amount) <= 0 ||
      !Intl.supportedValuesOf('currency').includes(currency))
  )
    invalid('Enter a positive price and currency, or leave price empty.');
  return { name, price: amount ? currency + ' ' + amount : '—', currency: amount ? currency : null };
}

async function refreshPreview(admin: SupabaseClient, url: string, ingestId: string, traceId: string) {
  const { previewProductLink } = await import('./productLinkPreview');
  return previewProductLink(admin, url, {
    ingestId, traceId, creatorLink: true, refresh: true, allowAiFallback: false,
  });
}

export function canRetryCreatorPreview(state: string) {
  return state.startsWith('pending_') || state === 'stale';
}

// Serialize edits, worker fills and publish on the same existing publication lease.
export async function saveCreatorDetails(
  userId: string,
  ingestId: string,
  externalId: string,
  input: Record<string, unknown>,
  background = false,
) {
  const lease = await acquirePublicationLease(createSupabaseAdmin(), ingestId, userId);
  try {
    const admin = createSupabaseAdmin(lease.fetch);
    const { data: ingest } = await admin
      .from('ingest_requests')
      .select('status,collection_id')
      .eq('id', ingestId)
      .eq('user_id', userId)
      .eq('platform', 'collection')
      .maybeSingle();
    if (!ingest || !['draft', 'ready_for_review', 'review_required'].includes(ingest.status))
      invalid('Only an open collection draft can be edited.');
    const { data: collection } = await admin
      .from('collections')
      .select('status')
      .eq('id', ingest.collection_id)
      .eq('creator_id', userId)
      .maybeSingle();
    if (!collection || !['draft', 'review_required', 'ready_for_review'].includes(collection.status))
      invalid('This collection cannot be edited.');
    const { data: link } = await admin
      .from('creator_product_links')
      .select('external_id')
      .eq('ingest_id', ingestId)
      .eq('creator_id', userId)
      .eq('external_id', externalId)
      .maybeSingle();
    if (!link) invalid('This product has no saved creator link.');
    const { data: row } = await admin
      .from('ingest_draft_products')
      .select('id,merchant_url,image,creator_state')
      .eq('ingest_request_id', ingestId)
      .eq('external_id', externalId)
      .eq('provider', 'manual')
      .maybeSingle();
    if (!row?.creator_state || !row.merchant_url) invalid('Product unavailable.');
    if (background && !canRetryCreatorPreview(row.creator_state)) return;
    if (!background && input.retryPreview === true) {
      if (!canRetryCreatorPreview(row.creator_state)) return;
      // Only use the stored merchant URL. Never trust a client-supplied URL or preview.
      const result = await refreshPreview(admin, row.merchant_url, ingestId, row.id)
        .catch(() => invalid('Still unavailable. Enter the product details or try again later.'));
      if (result.stale) invalid('The store is still unavailable. Your saved details are unchanged.');
      input = result;
      background = true;
    }
    const fields = background
      ? {
          name: String(input.name),
          price: String(input.price ?? '—'),
          currency: (input.currency as string) ?? null,
        }
      : creatorCorrection(input);
    let image = row.image;
    if (background) image = input.image || image;
    else if (input.image && input.image !== image) {
      const prefix =
        (getEnv('SUPABASE_URL') ?? '').replace(/\/$/, '') +
        '/storage/v1/object/public/creator-products/' +
        userId +
        '/';
      if (
        typeof input.image !== 'string' ||
        !input.image.startsWith(prefix) ||
        !/^[-\w]+\.jpg$/.test(input.image.slice(prefix.length))
      )
        invalid('Select a product image from your library.');
      image = input.image;
    }
    const { error } = await admin
      .from('ingest_draft_products')
      .update({
        ...fields,
        image,
        creator_state: background
          ? (input.pageEvidence as { soldOut?: boolean })?.soldOut
            ? 'sold_out'
            : 'merchant'
          : 'edited',
        catalog_product_id: null,
        resolution_status: 'UNRESOLVED',
      })
      .eq('id', row.id)
      .eq('creator_state', row.creator_state)
      .select('id')
      .single();
    if (error) throw Error('Could not save the product.');
    const { resolveIngestDrafts } = await import('../product-intelligence');
    await resolveIngestDrafts(admin, ingestId, ingestId, {
      externalIds: [externalId],
      creatorSuppliedUrlForExternalIds: [externalId],
    });
    const { data: saved } = await admin
      .from('ingest_draft_products')
      .select('catalog_product_id,resolution_status')
      .eq('id', row.id)
      .single();
    if (!saved?.catalog_product_id || !['VERIFIED', 'UNVERIFIED'].includes(saved.resolution_status))
      throw Error('Product saved. Retry to finish linking it.');
  } finally {
    await lease.release();
  }
}

export async function refreshCreatorDraft(admin: SupabaseClient, ingestId: string, draftId: string) {
  const { data: row, error } = await admin
    .from('ingest_draft_products')
    .select('external_id,merchant_url,creator_state')
    .eq('id', draftId)
    .eq('ingest_request_id', ingestId)
    .single();
  if (error) throw error;
  if (
    !row?.merchant_url ||
    !['pending_timeout', 'pending_transient', 'pending_limited', 'stale'].includes(row.creator_state)
  )
    return;
  const { data: ingest } = await admin
    .from('ingest_requests')
    .select('user_id,status')
    .eq('id', ingestId)
    .maybeSingle();
  if (!ingest || !['draft', 'review_required', 'ready_for_review'].includes(ingest.status)) return;
  try {
    const preview = await refreshPreview(admin, row.merchant_url, ingestId, draftId);
    await saveCreatorDetails(ingest.user_id, ingestId, row.external_id, preview, true);
  } catch (error) {
    if (['blocked', 'gone', 'incomplete'].includes(creatorFailure(String(error)))) return;
    throw error;
  }
}
