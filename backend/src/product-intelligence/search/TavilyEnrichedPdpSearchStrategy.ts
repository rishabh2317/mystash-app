import { merchantPhoto } from '../../product-observation/verifiedPhoto';
import { videoVersion } from '../../stages/findVideoPolicy';
import { merchantOfferGroupKey } from './merchantOfferDedupe';
import { manufacturerStore, regionalStore } from './manufacturers';
import {merchantCapability, merchantSearchQueries} from './merchantCapabilities';
import {countrySuitability} from '../../shopping/countrySuitability';
import type { MerchantEvidenceInput } from '../verification/merchantEvidence';
import { visualNonProduct, assessMerchantIdentity, candidateEvidence, qualifyMerchantEvidence, qualifyMerchantEvidenceSet } from '../verification/merchantEvidence';
import { merchantSkuDiscoveryQuery } from '../verification/merchantIdentity';
import type { SearchCandidate, SearchResult } from '../domain/types';
import type { MerchantEnrichmentService } from '../enrichment/MerchantEnrichmentService';
import { mergeEnrichedCandidates, validPriceValue } from '../enrichment/MetadataMergeService';
import type { ProductSearchProvider, SearchStrategy, SearchStrategyHints } from '../interfaces/ProductSearchProvider';
import { ingestLog } from '../../pipeline/ingestLog';
import { getPdpSearchHints, identityExpectationForSearch } from './pdpSearchHints';
import { classifyPdp } from './PdpClassifier';
import { classifyCandidatePage } from './CandidatePageClassifier';
import { decoratePdpCandidates, shortlistPdpCandidates, type ShortlistedCandidate } from './CandidateShortlister';
import { scoreCandidateDecisions } from '../scoring/CandidateScoring';
import { isStrongDirectUrlCandidate, merchantUrlsMatch, normalizeMerchantUrl } from './directUrlIdentity';
import { isExactProductBuyingUrl } from '../../shopping/productUrlIdentity';
import { localEvent } from '../../finops/meter';
import {readProductReferencePage} from '../../pipeline/productLinkPreview';
import {matchedReference, referencePublisher} from './productReference';
import { videoConsumer, productBudget, admitProductRequest, productPageLimit, hasPendingFindProducts, remainingProductRequests } from '../budget';
import { canonicalizeProductUrl } from '../../pipeline/urlCanonicalization';
import { compareAttributes } from '../../product-observation/contract';
import { assessProductIdentityCompatibility, isProductIdentityCompatible, merchantAttributeFacts } from './productIdentityCompatibility';
import {
  amazonPreferredSearchQuery,
  mergeSearchCandidates,
  officialPreferredSearchQuery,
  isAmazonPreferredMetadataCandidate,
  isOfficialPreferredMetadataCandidate,
  marketplacePreferredSearchQueries,
  pickPreferredMetadataTargets,
  shouldStopAfterPreferredMetadata,
  toDiscoveryCandidates,
} from './preferredMetadataTargets';

/**
 * Discovery (Serper) → shortlist many PDPs → enrich until fields fill → return all successes.
 * ProductResolver merges metadata and resolves shopping independently.
 */
export class TavilyEnrichedPdpSearchStrategy implements SearchStrategy {
  constructor(
    private readonly discovery: ProductSearchProvider,
    private readonly enrichment: MerchantEnrichmentService,
    private readonly ingestId: string,
    private readonly traceId: string,
    private readonly maxCandidates: number = 5,
  ) {}

  async search(query: string, hints?: SearchStrategyHints): Promise<SearchResult> {
    const merchantEvidence: MerchantEvidenceInput[] = [];
    const userImportExpansion = Boolean(hints?.enrichAllCommerce);
    const referenceSeed = !!(userImportExpansion && hints?.seedMerchantUrl && referencePublisher(hints.seedMerchantUrl,getPdpSearchHints().brand));
    const seed = hints?.seedMerchantUrl && !referenceSeed
      ? await this.enrichSeedUrl(hints.seedMerchantUrl, merchantEvidence)
      : null;
    const seedRetained = Boolean(seed);

    if (hints?.skipDiscoveryIfSeedStrong && seed && isStrongDirectUrlCandidate(seed)) {
      ingestLog('info', 'search.direct_url.used', {
        svc: 'product-intelligence',
        merchantUrl: seed.merchantUrl.slice(0, 160),
        skippedDiscovery: true,
        pdpScore: seed.pdpScore,
      });
      if (userImportExpansion) {
        // Should not happen for user-import (skipDiscoveryIfSeedStrong=false), but log clearly.
        ingestLog('info', 'merchant_discovery.skipped', {
          svc: 'product-intelligence',
          reason: 'strong_seed_skip_enabled',
          seedRetained: true,
          skippedDiscovery: true,
        });
      }
      return { kind: 'Succeeded', candidates: [seed], merchantEvidence, provider: 'direct_url' };
    }

    if (userImportExpansion) {
      ingestLog('info', 'merchant_discovery.started', {
        svc: 'product-intelligence',
        skippedDiscovery: false,
        seedRetained,
        skipDiscoveryIfSeedStrong: Boolean(hints?.skipDiscoveryIfSeedStrong),
        maxAdditionalMerchantOffers: hints?.maxAdditionalMerchantOffers ?? null,
        lightweightAdditionalMerchants: Boolean(hints?.lightweightAdditionalMerchants),
        reason: seedRetained
          ? 'user_import_seed_plus_discovery'
          : 'user_import_discovery_without_seed',
      });
    }

    const discovery = await this.discovery.search(query);
    if (userImportExpansion) return this.searchConsumerProduct(query,hints!,discovery,seed,merchantEvidence);
    if (discovery.kind === 'Failed') {
      if (userImportExpansion) {
        ingestLog('info', 'merchant_discovery.completed', {
          svc: 'product-intelligence',
          candidate_count: 0,
          qualifying_count: seedRetained ? 1 : 0,
          seed_retained: seedRetained,
          duplicates_removed: 0,
          final_offer_count: seedRetained ? 1 : 0,
          discoveryFailed: true,
        });
      }
      return seed
        ? { kind: 'Succeeded', candidates: [seed], merchantEvidence, provider: 'direct_url' }
        : discovery;
    }

    const pdpHints = getPdpSearchHints();
    if (!discovery.candidates.length) {
      if (userImportExpansion) {
        ingestLog('info', 'merchant_discovery.completed', {
          svc: 'product-intelligence',
          candidate_count: 0,
          qualifying_count: seedRetained ? 1 : 0,
          seed_retained: seedRetained,
          duplicates_removed: 0,
          final_offer_count: seedRetained ? 1 : 0,
          discoveryEmpty: true,
        });
      }
      return {
        kind: 'Succeeded',
        candidates: seed ? [seed] : [],
        provider: seed ? 'direct_url' : this.discovery.name,
      };
    }

    // Serper is discovery-only — never use search snippets/images as catalog metadata.
    const discoveryCandidates = toDiscoveryCandidates(discovery.candidates);
    const identityHints = identityExpectationForSearch(pdpHints, query);
    const shortlistLimit = userImportExpansion
      ? Math.max(1, hints?.maxAdditionalMerchantOffers ?? this.maxCandidates)
      : this.maxCandidates;
    const shortlisted = shortlistPdpCandidates(discoveryCandidates, identityHints, shortlistLimit);

    if (!shortlisted.length && !discoveryCandidates.length) {
      ingestLog('info', 'search.pdp.rank_empty', {
        svc: 'product-intelligence',
        provider: this.discovery.name,
        candidateCount: discoveryCandidates.length,
      });
      return {
        kind: 'Succeeded',
        candidates: seed ? [seed] : [],
        provider: this.discovery.name,
      };
    }

    let merchantRaw = discoveryCandidates;
    let pool = decoratePdpCandidates(discoveryCandidates, identityHints);
    const commerceCountry = hints?.commerceCountry ?? null;
    let preferred = pickPreferredMetadataTargets(pool, commerceCountry);
    let officialQueryUsed: string | null = null;
    let amazonQueryUsed: string | null = null;
    const marketplaceQueriesUsed: string[] = [];
    const hasOfficial = Boolean(preferred.find(isOfficialPreferredMetadataCandidate));
    const hasAmazon = Boolean(preferred.find(isAmazonPreferredMetadataCandidate));

    if (!hasOfficial || !hasAmazon || userImportExpansion) {
      const extraQueries: string[] = [];
      if (!hasOfficial) {
        officialQueryUsed = officialPreferredSearchQuery(query, pdpHints.brand);
        extraQueries.push(officialQueryUsed);
      }
      if (!hasAmazon || userImportExpansion) {
        amazonQueryUsed = amazonPreferredSearchQuery(query, commerceCountry);
        extraQueries.push(amazonQueryUsed);
      }
      if (userImportExpansion) {
        for (const mq of marketplacePreferredSearchQueries(query, commerceCountry)) {
          marketplaceQueriesUsed.push(mq);
          extraQueries.push(mq);
        }
      }
      const extraResults = await Promise.all(
        extraQueries.map((q) => this.discovery.search(q)),
      );
      const extraCandidates = extraResults.flatMap((result) =>
        result.kind === 'Succeeded' ? toDiscoveryCandidates(result.candidates) : [],
      );
      merchantRaw = mergeSearchCandidates(discoveryCandidates, extraCandidates);
      if (extraCandidates.length) {
        pool = decoratePdpCandidates(
          mergeSearchCandidates(discoveryCandidates, extraCandidates),
          identityHints,
        );
        preferred = pickPreferredMetadataTargets(pool, commerceCountry);
      }
    }

    ingestLog('info', 'metadata.enrichment.preferred_discovery', {
      svc: 'product-intelligence',
      preferredCount: preferred.length,
      preferredUrlList: preferred.map((c) => c.merchantUrl.slice(0, 160)).join(','),
      officialQueryUsed,
      amazonQueryUsed,
      marketplaceQueriesUsed: marketplaceQueriesUsed.join(' | ') || null,
      commerceCountry: commerceCountry ?? null,
    });

    // User-import: seed is retained separately; cap ADDITIONAL discovered merchants.
    // Preferred Official+Amazon always count first (full enrich for identity), then
    // fill remaining slots with lightweight URL-qualified merchants.
    const preferredForOffers = userImportExpansion
      ? preferred.slice(0, shortlistLimit)
      : preferred;
    const slotsLeft = userImportExpansion
      ? Math.max(0, shortlistLimit - preferredForOffers.length)
      : shortlisted.length;
    const remainingSource = userImportExpansion
      ? shortlistPdpCandidates(pool, identityHints, shortlistLimit + preferredForOffers.length)
      : shortlisted;
    const remaining = remainingSource
      .filter(
        (candidate) =>
          !preferredForOffers.some((target) =>
            merchantUrlsMatch(target.merchantUrl, candidate.merchantUrl),
          ),
      )
      .slice(0, userImportExpansion ? slotsLeft : remainingSource.length);
    preferred = preferredForOffers;

    const preferredResults =
      preferred.length > 0
        ? await Promise.all(preferred.map((best) => this.enrichShortlisted(best, identityHints, merchantEvidence)))
        : [];
    const preferredEnriched = preferredResults.filter(
      (candidate): candidate is SearchCandidate => candidate !== null,
    );

    const mergeInputs = seed
      ? [
          seed,
          ...preferredEnriched.filter((c) => !merchantUrlsMatch(c.merchantUrl, seed.merchantUrl)),
        ]
      : preferredEnriched;
    const preferredCompleteness =
      mergeInputs.length > 0 ? mergeEnrichedCandidates(mergeInputs).metadataCompleteness : 0;

    ingestLog('info', 'metadata.enrichment.preferred_pass', {
      svc: 'product-intelligence',
      preferredCount: preferred.length,
      preferredUrlList: preferred.map((c) => c.merchantUrl.slice(0, 160)).join(','),
      mergedCompleteness: preferredCompleteness,
    });

    let enrichedCandidates = preferredEnriched;
    // Creator path may stop after Official+Amazon when metadata is already rich.
    // User-import (`enrichAllCommerce`) always continues so all valid merchants remain.
    const stopAfterPreferred =
      !hints?.enrichAllCommerce &&
      preferred.length > 0 &&
      shouldStopAfterPreferredMetadata(preferredCompleteness);
    if (!stopAfterPreferred) {
      ingestLog('info', 'metadata.enrichment.fallback_pass', {
        svc: 'product-intelligence',
        remainingCount: remaining.length,
        mergedCompleteness: preferredCompleteness,
        lightweight: Boolean(hints?.lightweightAdditionalMerchants),
      });
      const fallbackResults = hints?.lightweightAdditionalMerchants
        ? remaining.map((best) => this.toLightweightCommerceCandidate(best, identityHints))
        : await Promise.all(remaining.map((best) => this.enrichShortlisted(best, identityHints, merchantEvidence)));
      enrichedCandidates = [
        ...preferredEnriched,
        ...fallbackResults.filter((candidate): candidate is SearchCandidate => candidate !== null),
      ];
    } else {
      ingestLog('info', 'metadata.enrichment.preferred_complete', {
        svc: 'product-intelligence',
        mergedCompleteness: preferredCompleteness,
        skippedCount: remaining.length,
      });
    }

    const beforeDedupe = seed
      ? [seed, ...enrichedCandidates]
      : enrichedCandidates;
    const merged: SearchCandidate[] = [];
    let duplicatesRemoved = 0;
    for (const candidate of beforeDedupe) {
      if (merged.some((existing) => merchantUrlsMatch(existing.merchantUrl, candidate.merchantUrl))) {
        duplicatesRemoved += 1;
        continue;
      }
      merged.push(candidate);
    }

    if (userImportExpansion) {
      const qualifying = merged.filter(
        (c) =>
          c.enrichmentSucceeded === true &&
          (c.capabilities?.commerce ?? false) &&
          c.pdpVerdict === 'pdp',
      );
      ingestLog('info', 'merchant_discovery.completed', {
        svc: 'product-intelligence',
        candidate_count: discoveryCandidates.length,
        qualifying_count: qualifying.length,
        seed_retained: seedRetained,
        duplicates_removed: duplicatesRemoved,
        final_offer_count: merged.length,
      });
      ingestLog('info', 'merchant_discovery.candidate_count', {
        svc: 'product-intelligence',
        count: discoveryCandidates.length,
      });
      ingestLog('info', 'merchant_discovery.qualifying_count', {
        svc: 'product-intelligence',
        count: qualifying.length,
      });
      ingestLog('info', 'merchant_discovery.seed_retained', {
        svc: 'product-intelligence',
        retained: seedRetained,
      });
      ingestLog('info', 'merchant_discovery.duplicates_removed', {
        svc: 'product-intelligence',
        count: duplicatesRemoved,
      });
      ingestLog('info', 'merchant_discovery.final_offer_count', {
        svc: 'product-intelligence',
        count: merged.length,
      });
    }

    return {
      kind: 'Succeeded',
      candidates: merged,
      merchantEvidence: [
        ...merchantEvidence,
        ...merchantRaw.filter(c => !merchantEvidence.some(e => merchantUrlsMatch(e.url, c.merchantUrl)))
          .map(c => ({ url: c.merchantUrl, discovery: { title: c.title, snippet: c.snippet, provider: this.discovery.name }, pageRead: 'NOT_ATTEMPTED' as const })),
      ],
      provider: this.discovery.name,
    };
  }

  private async searchConsumerProduct(
    query: string,
    hints: SearchStrategyHints,
    primary: SearchResult,
    seed: SearchCandidate | null,
    evidence: MerchantEvidenceInput[],
  ): Promise<SearchResult> {
    const identity = identityExpectationForSearch(getPdpSearchHints(), query);
    // Keep search thumbnails out of ranking, verification and the canonical image pool.
    const displayCandidates:SearchCandidate[]=[];
    const publicCandidates = (hits: SearchCandidate[]) => {
      for (const hit of hits) if(hit.displayThumbnail && displayCandidates.length<24)
        displayCandidates.push({...hit,image:hit.displayThumbnail});
      return toDiscoveryCandidates(hits).map(hit => ({
      ...hit, merchantUrl: canonicalizeProductUrl(hit.merchantUrl),
    }));
    };
    const primaryHits = primary.kind === 'Succeeded' ? publicCandidates(primary.candidates) : [];
    const attributes = identity.offerAttributes ?? [];
    const resemblesRequestedVariant = (candidate: SearchCandidate) => attributes.length > 0
      && compareAttributes(attributes, merchantAttributeFacts(attributes, { title: candidate.title })) === 'supported';
    // Search index facts only prioritize reads. The fetched page still controls verification.
    const readPriority = (candidate: SearchCandidate) =>
      2 * Number(assessMerchantIdentity(identity, { title: candidate.title, merchantUrl: candidate.merchantUrl }).ok)
      + Number(resemblesRequestedVariant(candidate));
    const visual = identity.visualMerchantPolicy === 2;
    const country = hints.commerceCountry ?? 'IN';
    const rankRegional = visual || (videoConsumer() && !!identity.brand && !!identity.model);
    const scores = new Map<SearchCandidate, number>();
    const priority = (hit: SearchCandidate) => {
      if (!rankRegional) return readPriority(hit);
      const cached = scores.get(hit);
      if (cached !== undefined) return cached;
      let url: URL;
      try { url = new URL(hit.merchantUrl); } catch { return -Infinity; }
      const local = regionalStore(hit.merchantUrl);
      const score = 10 * readPriority(hit) - (local === country ? 0 : countrySuitability(hit.merchantUrl, country)) +
        (manufacturerStore(url, identity.brand) ? 4 : 0);
      scores.set(hit,score);
      return score;
    };
    const shortlist = (hits: SearchCandidate[]) =>
      decoratePdpCandidates(hits, identity).filter(candidate => {
        const market = rankRegional && regionalStore(candidate.merchantUrl);
        if (market && market !== country) return false;
        if (visual && (visualNonProduct(candidate.merchantUrl) || countrySuitability(candidate.merchantUrl, country) >= 3)) return false;
        if (!candidate.capabilities.commerce || referencePublisher(candidate.merchantUrl,identity.brand)) return false;
        const { reason } = qualifyMerchantEvidence(identity, { url: candidate.merchantUrl, pageRead: 'NOT_ATTEMPTED' });
        return reason !== 'not_product_destination' && reason !== 'unsafe_destination';
      }).sort((a, b) => priority(b) - priority(a));
    const initial = shortlist(primaryHits);
    const merchantSeed = hints.seedMerchantUrl && !referencePublisher(hints.seedMerchantUrl,identity.brand) ? hints.seedMerchantUrl : null;
    let remaining = Math.max(0, Math.min(
      hints.maxAdditionalMerchantOffers ?? productPageLimit(),
      productPageLimit() - Number(Boolean(merchantSeed)),
      remainingProductRequests('pages'),
    ));
    let pageReadAttemptCount = Number(Boolean(merchantSeed));
    const destinationKey = (url: string) => normalizeMerchantUrl(canonicalizeProductUrl(url)) ?? url;
    const attempted = new Set(merchantSeed ? [destinationKey(merchantSeed)] : []);
    const candidates = seed ? [seed] : [];
    const readPages = async (pool: ShortlistedCandidate[], limit: number) => {
      const selected: ShortlistedCandidate[] = [];
      const seen = new Set(visual ? [...attempted].map(merchantOfferGroupKey) : []);
      const ordered = visual ? [...pool].sort((a,b) => priority(b)-priority(a)) : pool;
      const extra: ShortlistedCandidate[] = [];
      for (const candidate of ordered) {
        if (visual) {
          const group = merchantOfferGroupKey(candidate.merchantUrl);
          if (seen.has(group)) { extra.push(candidate); continue; }
          seen.add(group);
        }
        if (selected.length >= limit) break;
        const key = destinationKey(candidate.merchantUrl);
        if (attempted.has(key)) continue;
        attempted.add(key);
        selected.push(candidate);
      }
      for (const candidate of extra) {
        if (selected.length >= limit) break;
        const key = destinationKey(candidate.merchantUrl);
        if (!attempted.has(key)) { attempted.add(key); selected.push(candidate); }
      }
      remaining -= selected.length;
      pageReadAttemptCount += selected.length;
      const enriched = await Promise.all(selected.map(candidate => this.enrichShortlisted(candidate, identity, evidence)));
      for (const candidate of enriched) if (candidate) candidates.push(candidate);
    };

    // Keep a page read available for a recovered result when the initial pages fail.
    const shareBudget = hasPendingFindProducts();
    await readPages(initial, Math.min(remaining, shareBudget ? 1 : productPageLimit() - 1));
    const verifiedPages = qualifyMerchantEvidenceSet(identity, evidence).filter(item => item.state === 'PAGE_VERIFIED' &&
      (!visual || countrySuitability(item.url,country,item.countryAvailability) < 3));
    const hasVerifiedPage = verifiedPages.length > 0;
    const needsPhoto = hasVerifiedPage && !mergeEnrichedCandidates(candidates).heroImage;
    const needsRequestedVariant = attributes.length > 0 && !verifiedPages.some(item => item.variant?.status === 'matching');
    // Keep spare capacity for a later blocked page once this card has both a photo and a verified offer.
    if (visual && shareBudget && hasVerifiedPage) remaining = Math.min(remaining, 1);
    if (!visual && shareBudget && hasVerifiedPage && !needsPhoto && !needsRequestedVariant) remaining = 0;
    const variantQuery = hints.variantQuery && hints.variantQuery.toLowerCase() !== query.toLowerCase()
      ? hints.variantQuery
      : null;
    const hasUnreadInitial = initial.some(candidate =>
      !attempted.has(destinationKey(candidate.merchantUrl)),
    );
    const targeted: SearchCandidate[] = [];
    let targetedQueryCount = 0;
    let searchFailureCount = Number(primary.kind === 'Failed');
    if (remaining > 0 && !(visual && hasVerifiedPage && hasUnreadInitial && !needsRequestedVariant) && (!hasVerifiedPage || (needsRequestedVariant && variantQuery)
      || ((needsPhoto || candidates.length < 2) && !hasUnreadInitial))) {
      const retailerQuery = merchantSearchQueries(query, country, identity.category)[0]
        ?? amazonPreferredSearchQuery(query, country);
      // Recover broad family coverage first, then seek corroboration from a suitable retailer.
      const queries = [
        needsRequestedVariant && variantQuery ? variantQuery : officialPreferredSearchQuery(query, identity.brand),
        retailerQuery,
      ];
      const uniqueQueries = [...new Set(queries)].filter(value => value !== query).slice(0,remainingProductRequests('searches'));
      targetedQueryCount = uniqueQueries.length;
      const results = await Promise.allSettled(uniqueQueries.map(value => this.discovery.search(value)));
      for (const result of results) {
        if (result.status === 'fulfilled' && result.value.kind === 'Succeeded') {
          targeted.push(...publicCandidates(result.value.candidates));
        } else {
          searchFailureCount++;
        }
      }
    }

    // After an unproductive first wave, prefer a new route over another attempt at the same results.
    const recovered = shortlist(targeted);
    const raw = mergeSearchCandidates(primaryHits, targeted);
    const suppliedReference = hints.seedMerchantUrl && referencePublisher(hints.seedMerchantUrl,identity.brand) ? hints.seedMerchantUrl : null;
    const referenceUrl = identity.brand && identity.model && (suppliedReference ?? raw.find(hit =>
      referencePublisher(hit.merchantUrl,identity.brand) && !attempted.has(destinationKey(hit.merchantUrl))
      && assessMerchantIdentity(identity,{title:hit.title}).ok)?.merchantUrl);
    const existing = mergeEnrichedCandidates(candidates);
    let reference = null;
    const pendingOffers = [...initial,...recovered].some(hit => !attempted.has(destinationKey(hit.merchantUrl)));
    const reserveOfferRead = pendingOffers && (!hasVerifiedPage || needsRequestedVariant) ? 1 : 0;
    const missingDetails = !existing.heroImage || !existing.description || !Object.keys(existing.specifications).length;
    if (!(visual && pendingOffers) && remaining > reserveOfferRead && referenceUrl && missingDetails && admitProductRequest('pages')) {
      remaining--;
      pageReadAttemptCount++;
      const facts = await readProductReferencePage(referenceUrl).catch(() => undefined);
      if (facts) reference = matchedReference(referenceUrl,identity,facts);
      await localEvent('product_reference_page',{reads:1, matched:Number(Boolean(reference)), photo:Number(Boolean(reference?.image))});
    }
    await readPages(hasVerifiedPage && !needsRequestedVariant && !needsPhoto
      ? [...initial, ...recovered]
      : [...recovered, ...initial], remaining);

    ingestLog('info', 'merchant.discovery.evaluated', {
      draftId: hints.draftId,
      primaryCandidateCount: primaryHits.length,
      plausibleCandidateCount: initial.length,
      targetedQueryCount,
      pageReadAttemptCount,
      searchFailureCount,
      unavailablePageCount: evidence.filter(item => item.pageRead === 'UNAVAILABLE').length,
    });
    if (primary.kind === 'Failed' && searchFailureCount === targetedQueryCount + 1 && raw.length === 0 && !seed) {
      return primary;
    }
    return {
      kind: 'Succeeded',
      provider: this.discovery.name,
      candidates,
      ...(displayCandidates.length && {displayCandidates}),
      reference,
      merchantEvidence: [
        ...evidence,
        ...raw.filter(candidate => !referencePublisher(candidate.merchantUrl,identity.brand) && !evidence.some(item => merchantUrlsMatch(item.url, candidate.merchantUrl)))
          .map(candidate => ({
            url: candidate.merchantUrl,
            discovery: { title: candidate.title, snippet: candidate.snippet, provider: this.discovery.name },
            pageRead: 'NOT_ATTEMPTED' as const,
          })),
      ],
    };
  }

  /**
   * URL-only commerce candidate for user-import additional merchants.
   * Qualifies via existing shortlist + page/PDP classifiers; does not call Tavily.
   * Live price is deferred to MerchantPricingService.
   */
  private toLightweightCommerceCandidate(
    best: ShortlistedCandidate,
    pdpHints: ReturnType<typeof getPdpSearchHints>,
  ): SearchCandidate | null {
    if (
      !isProductIdentityCompatible(
        pdpHints,
        {
          title: best.title,
          brand: best.brand,
          model: best.model,
          merchantUrl: best.merchantUrl,
          category: best.category,
        },
        { requireBrandSupport: false },
      )
    ) {
      return null;
    }
    if (!best.capabilities.commerce) return null;
    if (best.pdpVerdict === 'not_pdp') {
      ingestLog('info', 'search.pdp.rejected', {
        svc: 'product-intelligence',
        merchantUrl: best.merchantUrl.slice(0, 160),
        reason: 'lightweight_not_pdp',
      });
      return null;
    }

    const classification = classifyPdp({
      url: best.merchantUrl,
      title: best.title,
      snippet: best.snippet,
      expectedBrand: pdpHints.brand,
    });
    if (classification.verdict === 'not_pdp') {
      ingestLog('info', 'search.pdp.rejected', {
        svc: 'product-intelligence',
        merchantUrl: best.merchantUrl.slice(0, 160),
        reason: 'lightweight_not_pdp',
        pdpClassifierScore: classification.score,
      });
      return null;
    }

    // URL-only enrichment lacks Tavily metadata signals. Accept shortlisted commerce
    // PDPs when the page classifier already admitted them, or the URL is an exact
    // product buying path (same helpers used elsewhere for qualification).
    const rankScore01 =
      typeof best.pdpScore === 'number' && Number.isFinite(best.pdpScore)
        ? Math.min(1, Math.max(0, best.pdpScore / 100))
        : 0;
    const exactBuying = isExactProductBuyingUrl(best.merchantUrl);
    const score = Math.max(
      classification.score,
      rankScore01,
      exactBuying ? 0.5 : 0,
      classification.verdict === 'pdp' ? classification.score : 0,
    );
    if (score < 0.45 && classification.verdict !== 'pdp' && !exactBuying) {
      return null;
    }

    const merchant =
      best.merchant?.trim() ||
      (() => {
        try {
          return new URL(best.merchantUrl).hostname.replace(/^www\./i, '');
        } catch {
          return 'merchant';
        }
      })();

    const candidate: SearchCandidate = {
      merchant,
      merchantUrl: best.merchantUrl,
      title: best.title,
      image: best.image,
      score: Math.min(1, Math.max(0.5, best.pdpScore / 100)),
      snippet: best.snippet,
      brand: best.brand,
      pdpScore: score,
      pdpVerdict: 'pdp',
      pdpReasons: [
        ...classification.reasons,
        ...(exactBuying ? ['exact_product_buying_url'] : []),
        'lightweight_shortlist',
      ],
      enrichmentSucceeded: true,
      sourceTier: best.sourceTier,
      sourceType: best.sourceType,
      pageType: best.pageType,
      capabilities: best.capabilities,
      candidatePageType: best.candidatePageType,
      shoppingEligible: true,
      enrichmentMeta: {
        enrichmentProvider: 'discovery_url_only',
        pdp_rank_score: best.pdpScore,
        pdp_classifier_score: score,
        pdp_classifier_reasons: classification.reasons,
        source_tier: classification.sourceTier,
        lightweight: true,
      },
    };
    const decisionScores = scoreCandidateDecisions(candidate);
    candidate.sourceAuthority = decisionScores.sourceAuthority;
    candidate.metadataScore = decisionScores.metadataScore;
    candidate.shoppingScore = decisionScores.shoppingScore;
    return candidate;
  }

  private async enrichShortlisted(
    best: ShortlistedCandidate,
    pdpHints: ReturnType<typeof getPdpSearchHints>,
    evidence: MerchantEvidenceInput[],
  ): Promise<SearchCandidate | null> {
      ingestLog('info', 'metadata.enrichment.started', {
        svc: 'product-intelligence',
        provider: this.discovery.name,
        merchantUrl: best.merchantUrl.slice(0, 160),
        sourceTier: best.sourceTier,
        sourceType: best.sourceType,
        pageType: best.pageType,
        metadataCapable: best.capabilities.metadata,
        commerceCapable: best.capabilities.commerce,
        pdpRankScore: best.pdpScore,
      });

      const started = Date.now();
      const enriched = await this.enrichment.enrich({
        merchantUrl: best.merchantUrl,
        titleHint: pdpHints.name ?? best.title,
        brandHint: pdpHints.brand,
        categoryHint: pdpHints.category,
        ingestId: this.ingestId,
        traceId: this.traceId,
      });
      if (enriched.kind === 'failed') {
        evidence.push({ url: best.merchantUrl, discovery: { title: best.title, snippet: best.snippet, provider: this.discovery.name }, pageRead: 'UNAVAILABLE' });
        ingestLog('info', 'search.pdp.rejected', {
          svc: 'product-intelligence',
          merchantUrl: best.merchantUrl.slice(0, 160),
          reason: 'enrichment_failed',
        });
        return null;
      }

      const m = enriched.metadata;
      evidence.push(this.pageEvidence(m, { title: best.title, snippet: best.snippet, provider: this.discovery.name }));
      if (lacksCommerceEvidence(m)) return null;
      const validPrice = validPriceValue(m.price, m.currency);
      if (m.price && !validPrice) {
        ingestLog('warn', 'metadata.price.rejected', {
          svc: 'product-intelligence',
          merchantUrl: best.merchantUrl.slice(0, 160),
          rejectedValue: m.price.slice(0, 80),
        });
      }
      const classification = classifyPdp({
        url: m.merchantUrl,
        title: m.title,
        expectedBrand: pdpHints.brand,
        metadata: {
          hasProductJsonLd: m.pageEvidence?.hasProductJsonLd,
          sku: m.pageEvidence?.sku,
          hasAddToCart: m.pageEvidence?.hasAddToCart,
          hasOffer: Boolean(validPrice),
          price: validPrice,
          productImage: m.primaryImage ?? m.image,
          specifications: m.specifications,
          merchantProductMetadata: m.metadataCompleteness >= 35,
        },
      });
      if (best.capabilities.commerce && classification.verdict !== 'pdp') {
        ingestLog('info', 'search.pdp.rejected', {
          svc: 'product-intelligence',
          merchantUrl: best.merchantUrl.slice(0, 160),
          pdpClassifierScore: classification.score,
          reason: classification.reasons.join(','),
        });
        return null;
      }

      const identity = assessProductIdentityCompatibility(pdpHints, {
        title: m.title, brand: m.brand, attributes:m.pageEvidence?.attributes, model: m.pageEvidence?.model,
        variantContext: m.identitySource === 'merchant_html' ? m.description : null,
        gtin: m.pageEvidence?.gtin, mpn: m.pageEvidence?.mpn,
        merchantUrl: m.merchantUrl, category: m.category,
      });
      if (!identity.ok) {
        ingestLog('info', 'search.pdp.rejected', {
          svc: 'product-intelligence',
          merchantUrl: best.merchantUrl.slice(0, 160),
          reason: 'identity_incompatible',
          identityReason: identity.reason,
        });
        return null;
      }

      const candidate: SearchCandidate = {
        attributes:m.pageEvidence?.attributes,
        merchant: m.merchant,
        merchantUrl: m.merchantUrl,
        title: m.title,
        image: m.primaryImage ?? m.image,
        score: Math.min(1, Math.max(0.5, best.pdpScore / 100)),
        snippet: best.snippet,
        brand: m.brand,
        model: m.pageEvidence?.model,
        variantContext: m.identitySource === 'merchant_html' ? m.description : null,
        gtin: m.pageEvidence?.gtin,
        mpn: m.pageEvidence?.mpn,
        description: m.description,
        price: validPrice,
        currency: m.currency,
        pdpScore: classification.score,
        pdpVerdict: classification.verdict,
        pdpReasons: classification.reasons,
        enrichmentSucceeded: true,
        sourceTier: best.sourceTier,
        sourceType: best.sourceType,
        pageType: best.pageType,
        capabilities: best.capabilities,
        candidatePageType: best.candidatePageType,
        shoppingEligible: best.capabilities.commerce && classification.verdict === 'pdp',
        category: m.category,
        enrichmentMeta: {
          merchantPageIdentity: this.pageEvidence(m).page,
          pageRead: m.pageRead,
        enrichmentProvider: m.provider,
          short_description: m.shortDescription,
          specifications: m.specifications,
          metadata_completeness: m.metadataCompleteness,
          price_source: m.priceSource,
          price_last_verified_at: m.priceLastVerifiedAt,
          primary_image: m.primaryImage,
          availability: m.availability,
          extracted_at: m.extractedAt,
          pdp_rank_score: best.pdpScore,
          pdp_classifier_score: classification.score,
          pdp_classifier_reasons: classification.reasons,
          source_tier: classification.sourceTier,
        },
      };
      const decisionScores = scoreCandidateDecisions(candidate);
      candidate.sourceAuthority = decisionScores.sourceAuthority;
      candidate.metadataScore = decisionScores.metadataScore;
      candidate.shoppingScore = decisionScores.shoppingScore;

      ingestLog('info', 'metadata.enrichment.completed', {
        svc: 'product-intelligence',
        merchantUrl: best.merchantUrl.slice(0, 160),
        sourceTier: best.sourceTier,
        sourceType: best.sourceType,
        pageType: best.pageType,
        commerceCapable: best.capabilities.commerce,
        sourceAuthority: decisionScores.sourceAuthority,
        metadataScore: decisionScores.metadataScore,
        shoppingScore: decisionScores.shoppingScore,
        pdpScore: candidate.pdpScore,
        metadataCompleteness: decisionScores.metadataCompleteness,
        independentProductSchema: m.pageEvidence?.hasProductJsonLd ?? false,
        priceAvailable: Boolean(validPrice),
        durationMs: Date.now() - started,
      });
      return candidate;
  }

  private pageEvidence(m: import('../enrichment/types').MerchantProductMetadata, discovery?: MerchantEvidenceInput['discovery']): MerchantEvidenceInput {
    const visual = getPdpSearchHints().visualMerchantPolicy === 2;
    const official = visual && !visualNonProduct(m.merchantUrl) && manufacturerStore(new URL(m.merchantUrl), getPdpSearchHints().brand);
    const model = m.pageEvidence?.model ?? (visual ? m.pageEvidence?.findModel : undefined);
    return { url: m.merchantUrl, discovery,
      ...(visual && {purchaseSignal: !!(m.pageEvidence?.hasAddToCart || (m.price && m.currency && m.priceSource === 'merchant'))}),
      countryAvailability:m.pageEvidence?.countryAvailability,
      ...(m.pageEvidence?.editorialScorePage || lacksCommerceEvidence(m) ? { editorialScorePage: true } : {}),
      pageRead: m.pageRead ?? (m.identitySource === 'merchant_html' || m.pageEvidence?.hasProductJsonLd ? 'READ' : m.identitySource === 'canonical_cache' ? 'NOT_ATTEMPTED' : 'UNAVAILABLE'),
      page: (m.pageRead === undefined || m.pageRead === 'READ') && (m.identitySource === 'merchant_html' || m.pageEvidence?.hasProductJsonLd) ? {
        attributes:m.pageEvidence?.attributes, title: m.pageEvidence?.name ?? (visual ? m.pageEvidence?.findHeading ?? m.title : m.title),
        brand: m.pageEvidence?.brand ?? (visual ? (official ? getPdpSearchHints().brand : null) : m.brand),
        model, variantContext: m.description,
        // Only the same merchant page's primary asset. A discovery thumbnail
        // must never be projected as an exact product photo.
        ...(videoConsumer() && !m.stale && m.pageRead==='READ' && m.identitySource==='merchant_html'
          && m.pageEvidence?.findSpecs && {
            verifiedPagePhoto: merchantPhoto(m.pageEvidence.findImage) ?? merchantPhoto(m.primaryImage ?? m.image) ?? undefined,
          }),
        ...(videoVersion.getStore()==='v2' && productBudget.getStore()?.consumer && m.pageEvidence?.findSpecs && {
          findSpecs:m.pageEvidence.findSpecs,findImage:m.pageEvidence.findImage,sku:m.pageEvidence.sku,
        }),
        gtin: m.pageEvidence?.gtin, mpn: m.pageEvidence?.mpn,
      } : undefined };
  }

  async discoverMerchantEvidence(query: string, country: string, options?: { includeBase?: boolean }): Promise<MerchantEvidenceInput[]> {
    // Independent merchant-only queries. Never change metadata/image discovery inputs.
    const queries = [...new Set([...(options?.includeBase ? [merchantSkuDiscoveryQuery(query, getPdpSearchHints().brand)] : []), amazonPreferredSearchQuery(query, country)])];
    const results = await Promise.all(queries.map(q => this.discovery.search(q).catch(() => null)));
    const evidence=results.flatMap(result => result?.kind === 'Succeeded'
      ? result.candidates.slice(0, this.maxCandidates).map(c => ({ ...candidateEvidence(c), discovery: { title: c.title, snippet: c.snippet, provider: result.provider } })) : []);
    const expected=identityExpectationForSearch(getPdpSearchHints(),query);
    if(qualifyMerchantEvidenceSet(expected,evidence).some(e=>e.usable&&countrySuitability(e.url,country,e.countryAvailability)===0))return evidence;
    // One broad regional fallback only after the preferred marketplace has no valid local offer.
    const fallback=await this.discovery.search(`${merchantSkuDiscoveryQuery(query,getPdpSearchHints().brand)} shipping to ${country}`).catch(()=>null);
    return [...evidence,...(fallback?.kind==='Succeeded'?fallback.candidates.slice(0,this.maxCandidates).map(c=>({...candidateEvidence(c),discovery:{title:c.title,snippet:c.snippet,provider:fallback.provider}})):[])];
  }

  private async enrichSeedUrl(seedUrl: string, evidence: MerchantEvidenceInput[]): Promise<SearchCandidate | null> {
    const pdpHints = getPdpSearchHints();
    ingestLog('info', 'metadata.enrichment.started', {
      svc: 'product-intelligence',
      provider: 'direct_url',
      merchantUrl: seedUrl.slice(0, 160),
    });
    const started = Date.now();
    const enriched = await this.enrichment.enrich({
      merchantUrl: seedUrl,
      titleHint: pdpHints.name,
      brandHint: pdpHints.brand,
      categoryHint: pdpHints.category,
      ingestId: this.ingestId,
      traceId: this.traceId,
      acceptPartialCache: false,
    });
    if (enriched.kind === 'failed') {
      ingestLog('info', 'search.direct_url.weak', {
        svc: 'product-intelligence',
        merchantUrl: seedUrl.slice(0, 160),
        reason: 'enrichment_failed',
      });
      return null;
    }
    const m = enriched.metadata;
    evidence.push(this.pageEvidence(m));
    if (lacksCommerceEvidence(m)) return null;
    const identityUrl = m.merchantUrl || seedUrl;
    const validPrice = validPriceValue(m.price, m.currency);
    const pdp = classifyPdp({
      url: identityUrl,
      title: m.title,
      expectedBrand: pdpHints.brand,
      metadata: {
        hasProductJsonLd: m.pageEvidence?.hasProductJsonLd,
        sku: m.pageEvidence?.sku,
        hasAddToCart: m.pageEvidence?.hasAddToCart,
        hasOffer: Boolean(validPrice),
        price: validPrice,
        productImage: m.primaryImage ?? m.image,
        specifications: m.specifications,
        merchantProductMetadata: m.metadataCompleteness >= 35,
      },
    });
    if (!isProductIdentityCompatible(pdpHints, { title: m.title, brand: m.brand, attributes:m.pageEvidence?.attributes, model: m.pageEvidence?.model,
        variantContext: m.identitySource === 'merchant_html' ? m.description : null, gtin: m.pageEvidence?.gtin, mpn: m.pageEvidence?.mpn, merchantUrl: identityUrl, category: m.category })) return null;
    const page = classifyCandidatePage({
      url: identityUrl,
      title: m.title,
      expectedBrand: pdpHints.brand,
      sourceTier: pdp.sourceTier,
    });
    const candidate: SearchCandidate = {
      merchant: m.merchant,
      merchantUrl: identityUrl,
      title: m.title,
      image: m.primaryImage ?? m.image,
      score: 1,
      brand: m.brand,
      model: m.pageEvidence?.model,
      variantContext: m.identitySource === 'merchant_html' ? m.description : null,
      gtin: m.pageEvidence?.gtin,
      mpn: m.pageEvidence?.mpn,
      description: m.description,
      price: validPrice,
      currency: m.currency,
      pdpScore: pdp.score,
      pdpVerdict: pdp.verdict,
      pdpReasons: pdp.reasons,
      enrichmentSucceeded: true,
      sourceTier: pdp.sourceTier,
      sourceType: page.sourceType,
      pageType: page.pageType,
      capabilities: page.capabilities,
      shoppingEligible: page.capabilities.commerce && pdp.verdict === 'pdp',
      category: m.category,
      enrichmentMeta: {
        merchantPageIdentity: this.pageEvidence(m).page,
        pageRead: m.pageRead,
        enrichmentProvider: m.provider,
        short_description: m.shortDescription,
        specifications: m.specifications,
        metadata_completeness: m.metadataCompleteness,
        price_source: m.priceSource,
        price_last_verified_at: m.priceLastVerifiedAt,
        primary_image: m.primaryImage,
        availability: m.availability,
        extracted_at: m.extractedAt,
        pdp_classifier_score: pdp.score,
        pdp_classifier_reasons: pdp.reasons,
        source_tier: pdp.sourceTier,
        identitySource: 'creator_supplied_url',
      },
    };
    const decisionScores = scoreCandidateDecisions(candidate);
    candidate.sourceAuthority = decisionScores.sourceAuthority;
    candidate.metadataScore = decisionScores.metadataScore;
    candidate.shoppingScore = decisionScores.shoppingScore;
    ingestLog('info', 'metadata.enrichment.completed', {
      svc: 'product-intelligence',
      merchantUrl: candidate.merchantUrl.slice(0, 160),
      sourceType: page.sourceType,
      pageType: page.pageType,
      commerceCapable: page.capabilities.commerce,
      pdpScore: candidate.pdpScore,
      metadataCompleteness: decisionScores.metadataCompleteness,
      durationMs: Date.now() - started,
      identitySource: 'creator_supplied_url',
    });
    return candidate;
  }
}

// A matching article headline is not a shopping destination.
export function lacksCommerceEvidence(m: import('../enrichment/types').MerchantProductMetadata) {
  if (!videoConsumer() || !(m.pageRead === 'READ' || m.identitySource === 'merchant_html')) return false;
  if (m.pageEvidence?.hasAddToCart || m.pageEvidence?.hasProductJsonLd ||
      (m.priceSource === 'merchant' && validPriceValue(m.price,m.currency)) || merchantCapability(m.merchantUrl)) return false;
  try { return !manufacturerStore(new URL(m.merchantUrl), getPdpSearchHints().brand); }
  catch { return true; }
}
