import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapExtractedProducts } from '../src/content-source/processing/mapCandidates';
import { hypothesisMayResolve } from '../src/content-source/processing/userAttachPolicy';
import { toUserProductDraft } from '../src/content-source/processing/ContentSourceResolutionService';
import { beginFindProduct, planFindProducts, withFindBudget } from '../src/product-intelligence/budget';
import { createProductIntelligence } from '../src/product-intelligence/factory';
import { userIdentityExpectation } from '../src/product-intelligence/search/pdpSearchHints';
import { observationFromEvidence } from '../src/product-observation/contract';
import { decideFindOffers } from '../src/product-observation/merchantActions';
import type { MerchantEvidence } from '../src/product-intelligence/verification/merchantEvidence';

// Same ordered video batch and budget as validateAndAttach. No user records or offer writes.
export async function replayMerchants(
  db: SupabaseClient,
  op: string,
  products: Parameters<typeof mapExtractedProducts>[0]['products'],
  country = 'IN',
) {
  const pi = createProductIntelligence(db, 'content-source', null, 'content-source');
  if (!pi) throw new Error('Product intelligence disabled');
  const rows = mapExtractedProducts({
    contentSourceId: op,
    products,
    extractionMethod: 'ai_extract',
    processorVersion: 'compare',
  }).map((row) => ({
    ...row,
    id: randomUUID(),
    catalogProductId: null,
    discoveredProductId: null,
    createdAt: '',
    updatedAt: '',
    schemaVersion: 1,
  }));
  return withFindBudget(async () => {
    const results = [];
    planFindProducts(rows.filter((p) => hypothesisMayResolve(p)).map((p) => p.id));
    for (const p of rows) {
      beginFindProduct(p.id);
      const name = p.name;
      if (!hypothesisMayResolve(p)) {
        results.push({ name, photo: !!p.image, state: 'discovery' });
        continue;
      }
      const draft = toUserProductDraft(p);
      draft.commerceCountry = country;
      const [match] = await pi.resolver.resolveForUserImport([draft]);
      const decision = decideFindOffers(
        p.id,
        country,
        userIdentityExpectation(draft),
        match,
        observationFromEvidence(p.evidence),
        p.evidence.videoIdentityEvidence,
      );
      const evidence = match?.merchantEvidence ?? match?.discovered?.metadata.merchant_evidence;
      const catalog = match?.catalogProductId
        ? await pi.catalog.getById(match.catalogProductId)
        : null;
      results.push({
        name,
        photo: !!(p.image || match?.discovered?.imageUrl || catalog?.imageUrl),
        state: match?.decision,
        status: decision.status,
        reason: decision.reason,
        merchants: decision.actions.map((a) => new URL(a.url).hostname),
        offers: decision.actions.map((a) => ({
          merchant: a.merchant,
          verifiedExact: a.verifiedExact,
          qualification: a.qualification,
        })),
        trace: Array.isArray(evidence)
          ? evidence.map((e: MerchantEvidence) => ({
              merchant: new URL(e.url).hostname,
              read: e.pageRead,
              state: e.state,
              reason: e.reason,
              variant: e.variant?.status,
            }))
          : [],
      });
    }
    return results;
  });
}
