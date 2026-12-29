import { addResource } from '../../finops/meter';
import { permittedRepresentative } from '../../product-observation/representativeImage';
import { verifiedExactMerchant, type MerchantEvidence } from '../verification/merchantEvidence';
import type { MergedProductMetadata } from './MetadataMergeService';
import { productKey, fold, type ProductKey, type Facts } from './productFacts';

export type ProductLookup = (key: ProductKey, category: string, needImage: boolean) => Promise<Facts | null>;

export async function enrichVerifiedProduct(
  e: MerchantEvidence | undefined,
  merged: Pick<MergedProductMetadata, 'heroImage' | 'gallery' | 'specifications' | 'metadataSources'>,
  category: string | null | undefined,
  lookup?: ProductLookup,
) {
  if (!e?.page || !verifiedExactMerchant(e)) return null;
  const page = e.page,
    key = productKey(page);
  const merchant = new URL(e.url).hostname;
  const sku = page.sku && /^[\w./-]{1,64}$/.test(page.sku) ? { host: merchant, value: page.sku } : undefined;
  const fields: Record<string, { source: string; provider: string; value: string }> = {};
  const seen = new Set(Object.keys(merged.specifications).map(fold));
  function fill(
    specs: Record<string, string>,
    image: string | null | undefined,
    source: string,
    provider: string,
  ) {
    let used = false;
    if (!merged.heroImage && image) {
      merged.heroImage = image;
      merged.gallery = [image, ...merged.gallery.filter((v) => v !== image)];
      fields.heroImage = { source, provider, value: image };
      used = true;
      addResource('find_product_photo_recovered');
    }
    for (const [label, value] of Object.entries(specs)) {
      if (seen.has(fold(label)) || seen.size >= 24) continue;
      seen.add(fold(label));
      merged.specifications[label] = value;
      fields['specifications.' + label] = { source, provider, value };
      used = true;
      addResource('find_product_spec_recovered');
    }
    if (used && !merged.metadataSources.includes(provider)) merged.metadataSources.push(provider);
  }
  // Same verified listing's selected product photo, under the existing merchant image policy.
  const selected =
    /(^|\.)amazon\.(?:in|com|co\.uk|de|fr|ca|com\.au)$/.test(merchant) &&
    /^https:\/\/(?:m\.media-amazon\.com|images(?:-[a-z]+)?\.ssl-images-amazon\.com)\/images\/I\/[\w.+%-]+\.jpe?g$/i.test(
      page.findImage ?? '',
    );
  fill(
    page.findSpecs ?? {},
    selected ? page.findImage : permittedRepresentative(page.findImage),
    'merchant',
    merchant,
  );
  const facts =
    key && lookup && (!merged.heroImage || seen.size < 4)
      ? await lookup(key, category ?? '', !merged.heroImage)
      : null;
  if (facts) fill(facts.specs, facts.image, facts.source, facts.id);
  if (!key && !sku && !Object.keys(fields).length) return null;
  return { fields, facts: { ...key, sku, ...(facts && { provider: facts.source, providerId: facts.id }) } };
}
