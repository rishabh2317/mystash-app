import { modelPhotos } from '../src/product-observation/modelPhoto';
import { unresolvedReason } from '../src/content-source/processing/userAttachPolicy';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mapExtractedProducts } from '../src/content-source/processing/mapCandidates';
import { hypothesisMayResolve } from '../src/content-source/processing/userAttachPolicy';
import { videoVersion } from '../src/stages/findVideoPolicy';
import { merchantPhoto } from '../src/product-observation/verifiedPhoto';
import {
  prioritizeMerchantReads,
  resolveFindBatch,
  toUserProductDraft,
} from '../src/content-source/processing/ContentSourceResolutionService';
import {
  FIND_BUDGET,
  beginFindProduct,
  findUsage,
  planFindProducts,
  withFindBudget,
} from '../src/product-intelligence/budget';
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
    const parallel = videoVersion.getStore() === 'v2';
    const eligible = rows.filter((p) => hypothesisMayResolve(p));
    const order =
      parallel && eligible.length > FIND_BUDGET.pages ? prioritizeMerchantReads(eligible) : eligible;
    planFindProducts(eligible.map((p) => p.id));
    const resolve = async (p: (typeof rows)[number]) => {
      const name = p.name;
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
      const catalog = match?.catalogProductId ? await pi.catalog.getById(match.catalogProductId) : null;
      return {
        name,
        photo: !!(
          catalog?.imageUrl ||
          decision.actions.some(
            (a) =>
              a.verifiedExact &&
              (merchantPhoto(a.evidence.page?.verifiedPagePhoto) ||
                (a.url === match?.discovered?.merchantUrl && merchantPhoto(match.discovered.imageUrl))),
          )
        ),
        candidatePhoto: !!(p.image || match?.discovered?.imageUrl || catalog?.imageUrl),
        ...findUsage(p.id),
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
      };
    };
    const results = new Map<string, Awaited<ReturnType<typeof resolve>>>();
    await resolveFindBatch(order, parallel, async (p) => {
      try {
        results.set(p.id, await resolve(p));
      } finally {
        beginFindProduct(p.id);
      }
    });
    const misses = new Map<string, string>();
    const references = await modelPhotos(
      db,
      rows.map((p) => ({
        id: p.id,
        title: p.name,
        imageUrl: p.image,
        discoverySeed: { brand: p.brand ?? undefined, model: p.model ?? undefined },
      })),
      misses,
    );
    return rows.map((p) => {
      const result = results.get(p.id) ?? {
        name: p.name,
        photo: false,
        candidatePhoto: !!p.image,
        state: 'discovery',
        reason: unresolvedReason(p),
        searches: 0,
        pages: 0,
      };
      return {
        ...result,
        similar: references.has(p.id),
        photoMiss: result.photo || references.has(p.id) ? undefined : misses.get(p.id),
      };
    });
  });
}
