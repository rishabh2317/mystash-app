import { readVideoId, storedVideoId } from './domain/identity';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentSourceRepository } from './ContentSourceRepository';
import { ENQUEUEABLE_STATUSES, PROCESSING_CLAIM_STATUSES, REPROCESSABLE_STATUSES } from './domain/lifecycle';
import type {
  ContentExtractionMethod,
  ContentMediaKind,
  ContentProcessingStatus,
  ContentSourceIdentity,
  ContentSourcePlatform,
  ContentSourceProductRecord,
  ContentSourceRecord,
  InsertContentSourceProductRow,
  InsertContentSourceRow,
} from './domain/types';

type ContentSourceRow = {
  id: string;
  platform: string;
  external_id: string;
  canonical_url: string | null;
  owner_id?: string | null;
  private_media_id?: string | null;
  media_kind: string;
  processing_status: string;
  pipeline_version: string;
  queued_at: string | null;
  last_processed_at: string | null;
  candidate_count: number | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
  schema_version: number;
};

function mapRow(row: ContentSourceRow): ContentSourceRecord {
  return {
    id: row.id,
    platform: row.platform as ContentSourcePlatform,
    ...(row.media_kind === 'VIDEO' ? readVideoId(row.external_id) : {externalId:row.external_id}),
    canonicalUrl: row.canonical_url,
    ownerId: row.owner_id ?? null,
    privateMediaId: row.private_media_id ?? null,
    mediaKind: row.media_kind as ContentMediaKind,
    processingStatus: row.processing_status as ContentProcessingStatus,
    pipelineVersion: row.pipeline_version,
    queuedAt: row.queued_at,
    lastProcessedAt: row.last_processed_at,
    candidateCount: row.candidate_count ?? 0,
    failureReason: row.failure_reason,
    title: (row as ContentSourceRow & { title?: string | null }).title ?? null,
    thumbnailUrl: (row as ContentSourceRow & { thumbnail_url?: string | null }).thumbnail_url ?? null,
    publishedAt: (row as ContentSourceRow & { published_at?: string | null }).published_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    schemaVersion: row.schema_version,
  };
}

export class SupabaseContentSourceRepository implements ContentSourceRepository {
  constructor(private readonly admin: SupabaseClient) {}

  async findById(id: string): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async findByIdentity(
    identity: Pick<ContentSourceIdentity, 'platform' | 'externalId' | 'findVersion'>,
  ): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .select('*')
      .eq('platform', identity.platform)
      .eq('external_id', storedVideoId(identity))
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async insert(row: InsertContentSourceRow): Promise<ContentSourceRecord> {
    const { data, error } = await this.admin
      .from('content_sources')
      .insert({
        platform: row.platform,
        external_id: storedVideoId(row),
        canonical_url: row.canonicalUrl,
        media_kind: row.mediaKind,
        processing_status: row.processingStatus,
        pipeline_version: row.pipelineVersion,
      })
      .select('*')
      .single();
    if (error) throw error;
    return mapRow(data as ContentSourceRow);
  }

  async patchDisplay(
    id: string,
    patch: { title?: string | null; thumbnailUrl?: string | null; publishedAt?: string | null },
  ): Promise<ContentSourceRecord | null> {
    const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.title !== undefined) body.title = patch.title;
    if (patch.thumbnailUrl !== undefined) body.thumbnail_url = patch.thumbnailUrl;
    if (patch.publishedAt !== undefined) body.published_at = patch.publishedAt;
    const { data, error } = await this.admin
      .from('content_sources')
      .update(body)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  /** Single conditional UPDATE — the status guard is evaluated by Postgres, not here. */
  async markQueued(id: string, queuedAt: string): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .update({
        processing_status: 'QUEUED',
        queued_at: queuedAt,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .in('processing_status', [...ENQUEUEABLE_STATUSES])
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async markRequeue(id: string, queuedAt: string): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .update({
        processing_status: 'QUEUED',
        queued_at: queuedAt,
        failure_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .in('processing_status', [...REPROCESSABLE_STATUSES])
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async markRevertToReceived(id: string): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .update({
        processing_status: 'RECEIVED',
        queued_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('processing_status', 'QUEUED')
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async markProcessing(id: string): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .update({
        processing_status: 'PROCESSING',
        failure_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .in('processing_status', [...PROCESSING_CLAIM_STATUSES])
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async markReady(
    id: string,
    params: { lastProcessedAt: string; candidateCount: number },
  ): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .update({
        processing_status: 'READY',
        last_processed_at: params.lastProcessedAt,
        candidate_count: params.candidateCount,
        failure_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('processing_status', 'PROCESSING')
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async markFailed(
    id: string,
    params: { lastProcessedAt: string; reason: string },
  ): Promise<ContentSourceRecord | null> {
    const { data, error } = await this.admin
      .from('content_sources')
      .update({
        processing_status: 'FAILED',
        last_processed_at: params.lastProcessedAt,
        failure_reason: params.reason.slice(0, 200),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .in('processing_status', ['QUEUED', 'PROCESSING'])
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapRow(data as ContentSourceRow) : null;
  }

  async replaceProducts(
    contentSourceId: string,
    rows: InsertContentSourceProductRow[],
    preserveExisting = false,
  ): Promise<ContentSourceProductRecord[]> {
    const table = this.admin.from('content_source_products');
    if (!preserveExisting) {
      const {error} = await table.delete().eq('content_source_id',contentSourceId).is('attachment_source',null);
      if (error) throw error;
    }
    if (!rows.length) return [];
    const values =         rows.map((row) => ({
          content_source_id: contentSourceId,
          position: row.position,
          external_id: row.externalId,
          name: row.name,
          brand: row.brand,
          model: row.model,
          category: row.category,
          price: row.price,
          currency: row.currency,
          image: row.image,
          merchant_url: row.merchantUrl,
          confidence: row.confidence,
          extraction_method: row.extractionMethod,
          sources: row.sources,
          evidence: row.evidence,
          processor_version: row.processorVersion,
          ...(preserveExisting ? {} : {
            catalog_product_id: row.catalogProductId ?? null,
            discovered_product_id: row.discoveredProductId ?? null,
            attachment_source: row.attachmentSource ?? null,
          }),
        }));
    const query = preserveExisting
      ? table.upsert(values,{onConflict:'content_source_id,external_id',defaultToNull:false})
      : table.insert(values);
    const {data,error} = await query.select('*');
    if (error) throw error;
    return ((data ?? []) as ContentSourceProductRow[]).map(mapProductRow);
  }

  async findProductByExternalId(
    contentSourceId: string,
    externalId: string,
  ): Promise<ContentSourceProductRecord | null> {
    const { data, error } = await this.admin
      .from('content_source_products')
      .select('*')
      .eq('content_source_id', contentSourceId)
      .eq('external_id', externalId)
      .maybeSingle();
    if (error) throw error;
    return data ? mapProductRow(data as ContentSourceProductRow) : null;
  }

  async insertProduct(row: InsertContentSourceProductRow): Promise<ContentSourceProductRecord> {
    const { data, error } = await this.admin
      .from('content_source_products')
      .insert({
        content_source_id: row.contentSourceId,
        position: row.position,
        external_id: row.externalId,
        name: row.name,
        brand: row.brand,
        model: row.model,
        category: row.category,
        price: row.price,
        currency: row.currency,
        image: row.image,
        merchant_url: row.merchantUrl,
        confidence: row.confidence,
        extraction_method: row.extractionMethod,
        sources: row.sources,
        evidence: row.evidence,
        processor_version: row.processorVersion,
        catalog_product_id: row.catalogProductId ?? null,
        discovered_product_id: row.discoveredProductId ?? null,
        attachment_source: row.attachmentSource ?? null,
      })
      .select('*')
      .single();
    if (error) throw error;
    return mapProductRow(data as ContentSourceProductRow);
  }

  async deleteProduct(contentSourceId: string, productId: string): Promise<boolean> {
    const { data, error } = await this.admin
      .from('content_source_products')
      .delete()
      .eq('content_source_id', contentSourceId)
      .eq('id', productId)
      .select('id');
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  async listProducts(contentSourceId: string): Promise<ContentSourceProductRecord[]> {
    const { data, error } = await this.admin
      .from('content_source_products')
      .select('*, catalog_products(image_url), discovered_products(image_url), find_offer_decisions(country)')
      .eq('content_source_id', contentSourceId)
      .order('position', { ascending: true });
    if (error) throw error;
    return ((data ?? []) as ContentSourceProductRow[]).map(mapProductRow);
  }

  async storeShoppingActions(productId:string, decision:import('../product-observation/merchantActions').FindOfferDecision, lease?:string, revision=0):Promise<void> {
    const {error} = await this.admin.rpc('find_commit_offers', {p_product:productId,p_decision:decision,p_lease:lease ?? null,p_revision:revision});
    if (error) throw error;
  }
  async bindProductResolution(
    productId: string,
    bind: {
      catalogProductId: string | null;
      discoveredProductId: string | null;
      image?: string | null;
    },
  ): Promise<ContentSourceProductRecord | null> {
    const patch: Record<string, unknown> = {
      catalog_product_id: bind.catalogProductId,
      discovered_product_id: bind.discoveredProductId,
      updated_at: new Date().toISOString(),
    };
    if (typeof bind.image === 'string' && bind.image.startsWith('http')) {
      patch.image = bind.image;
    }
    const { data, error } = await this.admin
      .from('content_source_products')
      .update(patch)
      .eq('id', productId)
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data ? mapProductRow(data as ContentSourceProductRow) : null;
  }

  async listBoundSourceIds(bind: {
    catalogProductId?: string | null;
    discoveredProductId?: string | null;
  }): Promise<string[]> {
    const catalogId = bind.catalogProductId?.trim() || null;
    const discoveredId = bind.discoveredProductId?.trim() || null;
    const ids = new Set<string>();
    if (catalogId) {
      const { data, error } = await this.admin
        .from('content_source_products')
        .select('content_source_id,content_sources!inner(owner_id,media_kind)')
        .is('content_sources.owner_id',null).neq('content_sources.media_kind','IMAGE')
        .eq('catalog_product_id', catalogId);
      if (error) throw error;
      for (const row of data ?? []) {
        if (typeof row.content_source_id === 'string') ids.add(row.content_source_id);
      }
    }
    if (discoveredId) {
      const { data, error } = await this.admin
        .from('content_source_products')
        .select('content_source_id,content_sources!inner(owner_id,media_kind)')
        .is('content_sources.owner_id',null).neq('content_sources.media_kind','IMAGE')
        .eq('discovered_product_id', discoveredId);
      if (error) throw error;
      for (const row of data ?? []) {
        if (typeof row.content_source_id === 'string') ids.add(row.content_source_id);
      }
    }
    return [...ids];
  }
}

type ContentSourceProductRow = {
  identity_revision?: number;
  find_offer_decisions?:{country:string}[];
  id: string;
  content_source_id: string;
  position: number;
  external_id: string;
  name: string;
  brand: string | null;
  model: string | null;
  category: string | null;
  price: string | null;
  currency: string | null;
  image: string | null;
  merchant_url: string | null;
  confidence: number | null;
  extraction_method: string;
  sources: unknown;
  evidence: unknown;
  processor_version: string;
  catalog_product_id: string | null;
  discovered_product_id: string | null;
  attachment_source?: string | null;
  created_at: string;
  updated_at: string;
  schema_version: number;
  catalog_products?: { image_url?: string | null } | { image_url?: string | null }[] | null;
  discovered_products?: { image_url?: string | null } | { image_url?: string | null }[] | null;
};

function nestedHttpImage(
  value: { image_url?: string | null } | { image_url?: string | null }[] | null | undefined,
): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  const image = row?.image_url?.trim();
  return image && image.startsWith('http') ? image : null;
}

function mapProductRow(row: ContentSourceProductRow): ContentSourceProductRecord {
  const stored = row.image?.trim() && row.image.startsWith('http') ? row.image : null;
  return {
    id: row.id,
    contentSourceId: row.content_source_id,
    identityRevision:row.identity_revision??0,
    evaluatedMarkets:row.find_offer_decisions?.map(d=>d.country),
    position: row.position,
    externalId: row.external_id,
    name: row.name,
    brand: row.brand,
    model: row.model,
    category: row.category,
    price: row.price,
    currency: row.currency,
    image: stored ?? nestedHttpImage(row.catalog_products) ?? nestedHttpImage(row.discovered_products),
    merchantUrl: row.merchant_url,
    confidence: row.confidence,
    extractionMethod: row.extraction_method as ContentExtractionMethod,
    sources: Array.isArray(row.sources) ? row.sources.filter((s): s is string => typeof s === 'string') : [],
    evidence:
      row.evidence && typeof row.evidence === 'object' && !Array.isArray(row.evidence)
        ? (row.evidence as Record<string, unknown>)
        : {},
    processorVersion: row.processor_version,
    catalogProductId: row.catalog_product_id ?? null,
    discoveredProductId: row.discovered_product_id ?? null,
    attachmentSource:
      row.attachment_source === 'CREATOR_MANUAL' ||
      row.attachment_source === 'CAMPAIGN' ||
      row.attachment_source === 'BRAND_FEED'
        ? row.attachment_source
        : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    schemaVersion: row.schema_version,
  };
}
