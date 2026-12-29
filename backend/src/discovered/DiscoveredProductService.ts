import {fold} from '../product-intelligence/enrichment/productFacts';
import {sameBarcode} from '../product-intelligence/search/productIdentityCompatibility';
import {publicImageUrl} from '../public-stash/publicMedia';
import type { DiscoveredProductDraft } from '../product-intelligence/domain/types';
import type {
  DiscoveredProductRepository,
  UpdateDiscoveredProductPatch,
} from './DiscoveredProductRepository';
import type { DiscoveredProductRecord } from './domain/types';

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return e.code === '23505' || Boolean(e.message?.toLowerCase().includes('duplicate'));
}

/** Same http(s) gate used across PI / enrichment image persistence. */
function httpImageUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

/**
 * Global discovered-product identity. Never writes catalog_products.
 */
export class DiscoveredProductService {
  constructor(private readonly repo: DiscoveredProductRepository) {}

  async getById(id: string): Promise<DiscoveredProductRecord | null> {
    return this.repo.findById(id);
  }

  /**
   * Backfill missing photos and verified Find facts without replacing an existing image.
   */
  private async maybeBackfill(
    existing: DiscoveredProductRecord,
    draft: DiscoveredProductDraft,
  ): Promise<DiscoveredProductRecord> {
    if (draft.metadata.find_product_facts) {
      const patch = productBackfill(existing,draft);
      if (!patch) return existing;
      return await this.repo.update(existing.id,patch,existing.updatedAt)
        ?? await this.repo.findById(existing.id) ?? existing;
    }
    if (existing.imageUrl) return existing;
    const imageUrl = httpImageUrl(draft.imageUrl);
    if (!imageUrl) return existing;
    const updated = await this.repo.update(existing.id, { imageUrl });
    return updated ?? existing;
  }

  async getOrCreate(
    draft: DiscoveredProductDraft,
    processorVersion: string | null = null,
  ): Promise<{ record: DiscoveredProductRecord; created: boolean }> {
    const existing = await this.repo.findByIdentityKey(draft.identityKey);
    if (existing) {
      const record = await this.maybeBackfill(existing, draft);
      return { record, created: false };
    }

    try {
      const record = await this.repo.insert({
        identityKey: draft.identityKey,
        name: draft.name,
        brand: draft.brand,
        model: draft.model,
        category: draft.category,
        imageUrl: draft.imageUrl,
        price: draft.price,
        currency: draft.currency,
        merchant: draft.merchant,
        merchantUrl: draft.merchantUrl,
        metadata: draft.metadata,
        matchConfidence: draft.matchConfidence,
        completeness: draft.completeness,
        processorVersion,
      });
      return { record, created: true };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const winner = await this.repo.findByIdentityKey(draft.identityKey);
      if (!winner) throw err;
      const record = await this.maybeBackfill(winner, draft);
      return { record, created: false };
    }
  }

  /** In-place merchant enrichment after Bag insertion. Never creates catalog rows. */
  async applyEnrichment(
    id: string,
    draft: DiscoveredProductDraft,
    processorVersion: string | null = null,
  ): Promise<DiscoveredProductRecord | null> {
    const patch: UpdateDiscoveredProductPatch = {
      name: draft.name,
      brand: draft.brand,
      model: draft.model,
      category: draft.category,
      imageUrl: draft.imageUrl,
      price: draft.price,
      currency: draft.currency,
      merchant: draft.merchant,
      merchantUrl: draft.merchantUrl,
      metadata: {
        ...draft.metadata,
        enrichmentStatus: 'ready',
      },
      matchConfidence: draft.matchConfidence,
      completeness: draft.completeness,
      processorVersion,
    };
    return this.repo.update(id, patch);
  }
}

function productBackfill(
  existing: DiscoveredProductRecord,
  draft: DiscoveredProductDraft,
): UpdateDiscoveredProductPatch | null {
  if (
    existing.internalStatus !== 'ACTIVE' ||
    !existing.merchantUrl ||
    existing.merchantUrl !== draft.merchantUrl
  )
    return null;
  const object = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const before = object(existing.metadata.find_product_facts);
  const after = object(draft.metadata.find_product_facts);
  for (const field of ['brand', 'model'] as const) {
    if (existing[field] && draft[field] && fold(existing[field]) !== fold(draft[field])) return null;
  }
  for (const field of ['brand', 'mpn', 'providerId'] as const) {
    if (before[field] && after[field] && fold(before[field]) !== fold(after[field])) return null;
  }
  if (before.gtin && after.gtin && !sameBarcode(String(before.gtin), String(after.gtin))) return null;
  const a = object(before.sku),
    b = object(after.sku);
  if (a.value && b.value && (a.host !== b.host || a.value !== b.value)) return null;
  const specifications = { ...object(existing.metadata.specifications) };
  const seen = new Set(Object.keys(specifications).map(fold));
  const fields = { ...object(existing.metadata.field_provenance) };
  const incoming = object(draft.metadata.field_provenance);
  const imageUrl = !existing.imageUrl && publicImageUrl(draft.imageUrl);
  let changed = !!imageUrl;
  if (imageUrl && object(incoming.heroImage).value === imageUrl) fields.heroImage = incoming.heroImage;
  for (const [key, value] of Object.entries(object(draft.metadata.specifications))) {
    const field = 'specifications.' + key;
    if (seen.has(fold(key)) || typeof value !== 'string' || object(incoming[field]).value !== value) continue;
    specifications[key] = value;
    fields[field] = incoming[field];
    seen.add(fold(key));
    changed = true;
  }
  const facts = { ...before };
  for (const [key, value] of Object.entries(after))
    if (value != null && facts[key] == null) {
      facts[key] = value;
      changed = true;
    }
  if (!changed) return null;
  return {
    ...(imageUrl && { imageUrl }),
    metadata: {
      ...existing.metadata,
      find_product_facts: facts,
      specifications,
      field_provenance: fields,
      ...(imageUrl && { primary_image: imageUrl }),
    },
  };
}
