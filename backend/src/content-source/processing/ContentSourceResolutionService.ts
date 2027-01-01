import {unresolvedReason} from './userAttachPolicy';
import { sourceVideoVersion, videoVersion } from '../../stages/findVideoPolicy';
import { productPhotoUrl } from '../../product-observation/productPhoto';
import { withOperation } from '../../finops/meter';
import { observationFromEvidence } from '../../product-observation/contract';
import {withFindBudget,findUsage,planFindProducts,beginFindProduct,FIND_BUDGET} from '../../product-intelligence/budget';
import {decideFindOffers} from '../../product-observation/merchantActions';
import { qualifyMerchantEvidence, type MerchantEvidence } from '../../product-intelligence/verification/merchantEvidence';
import type { CartService } from '../../cart/CartService';
import { getPipelineConfig } from '../../config/pipelineConfig';
import { getProductIntelligenceConfig } from '../../product-intelligence/config';
import type { DiscoveredProductService } from '../../discovered/DiscoveredProductService';
import { logger } from '../../logger';
import { assertImportWorkActive } from '../../user-import/workContext';
import { resolveCountryCode } from '../../merchant-pricing/country';
import type { AiDraftInput, CatalogProduct, ResolveDraftResult } from '../../product-intelligence/domain/types';
import { ProductNormalizer } from '../../product-intelligence/normalizer/ProductNormalizer';
import {
  scoreProductSpecificity,
  textSupportsProductLine,
  userSearchLineTokens,
} from '../../product-intelligence/specificity/ProductSpecificityScorer';
import type { DiscoveredProductRecord } from '../../discovered/domain/types';
import { resolvePersistableCategory } from '../../product-intelligence/domain/categoryTaxonomy';
import {
  isAffiliateOrSocialRedirectUrl,
  isQualifyingMerchantSeedUrl,
  merchantUrlsMatch,
} from '../../product-intelligence/search/directUrlIdentity';
import { assessMerchantIdentity as assessProductIdentityCompatibility } from '../../product-intelligence/verification/merchantEvidence';
import { catalogMatchesFind, buyUrlContradictsExpectation } from '../../product-intelligence/verification/catalogIdentity';
import {
  pdpSearchHintsAls,
  userIdentityExpectation,
} from '../../product-intelligence/search/pdpSearchHints';
import type { ContentSourceRepository } from '../ContentSourceRepository';
import type { ContentSourceProductRecord } from '../domain/types';
import { enqueueContentSourceEnrichment } from '../jobs/contentSourceQueue';
import type { UserCommerceCountryPort, UserImportLookupPort } from '../ports';
import { imageListingOnly, packageLookupCandidate, hypothesisMayResolve, isAttachableUserDecision } from './userAttachPolicy';
import { privateImageContext } from '../../user-import/media/privacy';
import { publicMerchantIdentity } from '../../user-import/media/publicIdentity';

const lineNormalizer = new ProductNormalizer();

function httpImageUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return /^https?:\/\//i.test(trimmed) ? productPhotoUrl(trimmed) : null;
}

function lineTokensForDraft(draft: AiDraftInput): string[] {
  const norm = lineNormalizer.normalize(draft);
  const specificity = scoreProductSpecificity(
    draft,
    norm,
    getProductIntelligenceConfig().specificityMin,
  );
  return userSearchLineTokens(specificity, norm);
}

export type UserImportResolvePort = {
  resolveForUserImport(drafts: AiDraftInput[]): Promise<ResolveDraftResult[]>;
  getCatalogProduct?(id: string): Promise<CatalogProduct | null>;
};

/**
 * User-import resolution. The only Stash write is `attachValidatedBagLine`.
 * A candidate stays unbound until identity validation produces an attachable decision.
 */
export class ContentSourceResolutionService {
  constructor(
    private readonly sources: ContentSourceRepository,
    private readonly discovered: DiscoveredProductService,
    private readonly resolver: UserImportResolvePort,
    private readonly userImports: UserImportLookupPort,
    private readonly cart: CartService,
    private readonly userCountry: UserCommerceCountryPort | null = null,
    private readonly reviewAssessment?: (product: ContentSourceProductRecord, result?: ResolveDraftResult) => Promise<void>,
  ) {}

  /**
   * Resolve every unbound candidate, persist only attachable outcomes, then
   * fan already-bound products into each importer's Bag.
   * Returns the number of bound products.
   */
  async resolveAndFanOut(contentSourceId: string, userImportId?: string, productIds?:readonly string[], repairBoundPhotos = false): Promise<number> {
    const source=await this.sources.findById(contentSourceId);
    if(source?.mediaKind==='IMAGE'&&!privateImageContext.getStore())return privateImageContext.run(true,()=>this.resolveAndFanOut(contentSourceId,userImportId,productIds,repairBoundPhotos));
    await withFindBudget(()=>this.validateAndAttach(contentSourceId, userImportId, productIds, repairBoundPhotos));
    await this.fanOutAll(contentSourceId);
    const products = await this.sources.listProducts(contentSourceId);
    return products.filter((product) => product.catalogProductId || product.discoveredProductId).length;
  }

  /** Queue PI merchant enrichment for an already-attached discovered product. */
  async enqueueMerchantEnrichment(
    contentSourceId: string,
    userImportId: string,
    traceId?: string,
  ): Promise<void> {
    const products = await this.sources.listProducts(contentSourceId);
    for (const product of products) {
      if (!product.discoveredProductId) continue;
      try {
        await enqueueContentSourceEnrichment({
          contentSourceId,
          contentSourceProductId: product.id,
          discoveredProductId: product.discoveredProductId,
          userImportId,
          traceId,
        });
      } catch (err) {
        logger.warn(
          { err, contentSourceId, discoveredProductId: product.discoveredProductId },
          'content_source.enrich.enqueue_failed',
        );
      }
    }
  }

  /**
   * In-place update of a discovered product that was already attached.
   * A rejected or weak result does not overwrite the row and does not insert one.
   */
  async enrichDiscoveredProduct(input: {
    contentSourceId: string;
    contentSourceProductId: string;
    discoveredProductId: string;
    userImportId?: string;
    commerceCountry?: string | null;
  }, retry = 0): Promise<void> {
    return withOperation({id:input.userImportId ?? input.contentSourceId,kind:'find',action:'enrichment'}, () => this.enrichOwned(input),retry);
  }

  private async enrichOwned(input: Parameters<ContentSourceResolutionService['enrichDiscoveredProduct']>[0]): Promise<void> {
    if ((await this.sources.findById(input.contentSourceId))?.mediaKind==='IMAGE') return;
    const product = (await this.sources.listProducts(input.contentSourceId)).find(
      (row) => row.id === input.contentSourceProductId,
    );
    if (!product || product.discoveredProductId !== input.discoveredProductId) return;
    if (!hypothesisMayResolve(product) || product.evidence.videoIdentityEvidence) return;

    const draft = await this.draftForResolve(product, input.userImportId, input.commerceCountry);
    const lineTokens = lineTokensForDraft(draft);
    const result = await this.resolveDraft(draft);
    if (!result?.discovered || !isAttachableUserDecision(result.decision)) return;
    const expectation = userIdentityExpectation(draft);
    if (!discoveredDraftMatchesExpectation(result.discovered, expectation, lineTokens)) return;

    const processorVersion = getPipelineConfig().pipelineVersion;
    await this.discovered.applyEnrichment(
      input.discoveredProductId,
      {
        ...result.discovered,
        category:
          resolvePersistableCategory(result.discovered.category, product.category) ??
          result.discovered.category,
      },
      processorVersion,
    );
  }

  private async resolutionProducts(sourceId: string, privateImage: boolean) {
    const products = await this.sources.listProducts(sourceId);
    // A frame-level logo and quantity cannot disambiguate multiple products.
    return privateImage && products.length === 1 ? [packageLookupCandidate(products[0]!)] : products;
  }

  private async validateAndAttach(contentSourceId: string, userImportId?: string, productIds?:readonly string[], repairBoundPhotos = false): Promise<void> {
    const source = await this.sources.findById(contentSourceId);
    if (!source) return;
    let products = await this.resolutionProducts(source.id, source.mediaKind === 'IMAGE');
    const processorVersion = getPipelineConfig().pipelineVersion;
    const imports = await this.userImports.listByContentSourceId(contentSourceId);
    const countryImportId = userImportId ?? imports[0]?.id;

    if(source.mediaKind==='VIDEO'){
      const eligible=products.filter(p=>(!productIds || productIds.includes(p.id)) &&
        hypothesisMayResolve(p) && (!p.image || !(p.catalogProductId||p.discoveredProductId)));
      if(videoVersion.getStore()==='v2' && eligible.length>FIND_BUDGET.pages){
        const ids=new Set(eligible.map(p=>p.id));
        const ranked=prioritizeMerchantReads(eligible);
        let cursor=0;
        products=products.map(p=>ids.has(p.id)?ranked[cursor++]:p);
      }
      planFindProducts(eligible.map(p=>p.id));
    }
    const decisions=new Map<string,string>();
    const resolveProduct=async(product:ContentSourceProductRecord)=>{
      if(productIds && !productIds.includes(product.id))return;
      if(source.mediaKind==='VIDEO' && videoVersion.getStore()!=='v2')beginFindProduct(product.id);
      const draft = await this.draftForResolve(product, countryImportId, null);
      if(product.evidence.refinedFinding===true && (product.image || (!product.catalogProductId && !product.discoveredProductId)) && product.evaluatedMarkets?.includes(draft.commerceCountry??''))return;
      const expectation = userIdentityExpectation(draft);
      const lineTokens = lineTokensForDraft(draft);
      if (!hypothesisMayResolve(product, source.mediaKind === 'IMAGE')) {
        logger.info({event:'find.offers.skipped',draftId:product.id,mediaKind:source.mediaKind,reason:source.mediaKind==='VIDEO'?unresolvedReason(product):'source_identity_insufficient'},
          'find.offers.skipped');
        if (source.mediaKind === 'IMAGE') {
          logger.info({ contentSourceId, draftId: product.id, event: 'find.image.identity_evidence_insufficient' });
        }
        await this.assessReview(product);
        if (product.catalogProductId || product.discoveredProductId) {
          await this.sources.bindProductResolution(product.id, {
            catalogProductId: null,
            discoveredProductId: null,
          });
        }
        return;
      }

      const listingOnly = product.evidence.videoIdentityEvidence === 'identifier_only' || source.mediaKind === 'IMAGE' && imageListingOnly(product);
      const visual = product.evidence.videoIdentityEvidence === 'gemini_visual';
      if (product.catalogProductId && !listingOnly && !visual) {
        const catalogOk = await this.catalogHitMatchesExpectation(
          product.catalogProductId,
          expectation,
          lineTokens,
        );
        if (catalogOk) {
          const stored = (await this.resolver.getCatalogProduct?.(product.catalogProductId))?.imageUrl;
          if (repairBoundPhotos) await this.restoreBoundImage(product, draft, stored);
          else await this.copyBoundImage(product, stored);
          return;
        }
        await this.sources.bindProductResolution(product.id, {
          catalogProductId: null,
          discoveredProductId: null,
        });
      } else if (product.discoveredProductId && !listingOnly && !visual) {
        const discoveredOk = await this.discoveredMatchesExpectation(
          product.discoveredProductId,
          expectation,
          lineTokens,
        );
        if (discoveredOk) {
          const record = await this.discovered.getById(product.discoveredProductId);
          if (repairBoundPhotos) await this.restoreBoundImage(product, draft, record?.imageUrl);
          else await this.copyBoundImage(product, record?.imageUrl);
          return;
        }
        await this.sources.bindProductResolution(product.id, {
          catalogProductId: null,
          discoveredProductId: null,
        });
      }

      const result = await this.resolveDraft(draft);
      decisions.set(product.id,result?.decision??'resolver_unavailable');
      const decision=decideFindOffers(product.id,draft.commerceCountry!,expectation,result,
        observationFromEvidence(product.evidence),product.evidence.videoIdentityEvidence ?? product.evidence.imageIdentityEvidence);
      const confirmed = !visual || (!!result && ['created_verified','updated_verified'].includes(result.decision)
        && (!result.discovered || merchantUrlsMatch(result.merchantUrl,result.discovered.merchantUrl))
        && decision.actions.some(action => (!action.evidence.variant || action.evidence.variant.status === 'matching') && merchantUrlsMatch(action.url,result.merchantUrl)));
      if (visual && !confirmed && (product.catalogProductId || product.discoveredProductId)) {
        await this.sources.bindProductResolution(product.id,{catalogProductId:null,discoveredProductId:null});
      }
      await this.bindResolvedFind(confirmed ? product : {...product,catalogProductId:null,discoveredProductId:null}, confirmed ? result : undefined, listingOnly, source.mediaKind === 'IMAGE', expectation, lineTokens, processorVersion, draft);
      await this.sources.storeShoppingActions(product.id,decision,undefined,product.identityRevision);
      logger.info({event:'find.offers.persisted',draftId:product.id,mediaKind:source.mediaKind,market:decision.country,
        outcome:decision.status,reason:decision.reason,actionCount:decision.actions.length},'find.offers.persisted');

    };
    const adaptive=source.mediaKind==='VIDEO' && videoVersion.getStore()==='v2';
    await resolveFindBatch(products,adaptive,async product=>{
      if(!adaptive || (productIds && !productIds.includes(product.id)))return resolveProduct(product);
      try {await resolveProduct(product);}
      finally {
        beginFindProduct(product.id);
        const usage=findUsage(product.id);
        logger.info({event:'find.merchant.usage',draftId:product.id,...usage,
          skip:usage.searches?undefined:usage.searchSkip??decisions.get(product.id)??(
            !hypothesisMayResolve(product)?unresolvedReason(product):
            product.catalogProductId||product.discoveredProductId?'bound_product':
            product.evidence.refinedFinding?'already_evaluated':'resolution_interrupted')},'find.merchant.usage');
      }
    });
  }

  private async bindResolvedFind(product: ContentSourceProductRecord, result: ResolveDraftResult | undefined,
    listingOnly: boolean, privateImage: boolean, expectation: ReturnType<typeof userIdentityExpectation>,
    lineTokens: string[], processorVersion: string, draft: AiDraftInput): Promise<void> {
    await this.assessReview(product, result);
    if (listingOnly || !result || !isAttachableUserDecision(result.decision)) return;

    if (result.catalogProductId) {
      const catalogOk = await this.catalogHitMatchesExpectation(
        result.catalogProductId,
        expectation,
        lineTokens,
      );
      if (!catalogOk) return;
      const catalog = await this.resolver.getCatalogProduct?.(result.catalogProductId);
      await this.sources.bindProductResolution(product.id, {
        catalogProductId: result.catalogProductId,
        discoveredProductId: null,
        image: httpImageUrl(product.image) ?? httpImageUrl(catalog?.imageUrl),
      });
      if (!httpImageUrl(product.image) && !httpImageUrl(catalog?.imageUrl)) {
        await this.restoreBoundImage({ ...product, catalogProductId: result.catalogProductId, discoveredProductId: null },
          draft);
      }
      return;
    }

    if (!result.discovered || !discoveredDraftMatchesExpectation(result.discovered, expectation, lineTokens)) return;
    const shared = privateImage ? publicMerchantIdentity(result.discovered) : result.discovered;
    if (!shared || !discoveredDraftMatchesExpectation(shared,expectation,lineTokens)) return;
    const saved = await this.discovered.getOrCreate(shared, processorVersion);
    if (!discoveredRecordMatchesExpectation(saved.record, expectation, lineTokens)) return;
    await this.sources.bindProductResolution(product.id, {
      catalogProductId: null,
      discoveredProductId: saved.record.id,
      image: httpImageUrl(product.image) ?? httpImageUrl(saved.record.imageUrl),
    });
  }

  /** A retry must still own its lease and the identity revision it evaluated. */
  async retryOffers(sourceId:string, productId:string, country:string, lease:string):Promise<void> {
    const source=await this.sources.findById(sourceId);
    if(!source) return;
    const run=async()=>{
      const imports=await this.userImports.listByContentSourceId(sourceId);
      const owner=imports.find(row=>!row.hiddenAt && row.interestKind!=='place' && (!source.ownerId || row.userId===source.ownerId));
      if(!owner) return;
      const product=(await this.resolutionProducts(sourceId, source.mediaKind === 'IMAGE')).find(row=>row.id===productId);
      if(!product || !hypothesisMayResolve(product,source.mediaKind==='IMAGE')) return;
      const draft=await this.draftForResolve(product,undefined,country);
      const result=await this.resolveDraft(draft);
      await this.sources.storeShoppingActions(productId,decideFindOffers(productId,country,userIdentityExpectation(draft),
        result,observationFromEvidence(product.evidence),product.evidence.videoIdentityEvidence ?? product.evidence.imageIdentityEvidence),lease,product.identityRevision);
    };
    await withOperation({id:lease,sourceId,kind:'background',action:'offer_recovery'},
      () => {
        if(source.mediaKind!=='VIDEO')return privateImageContext.run(source.mediaKind==='IMAGE',run);
        const version=sourceVideoVersion(source);
        return videoVersion.run(version,()=>privateImageContext.run(false,run));
      });
  }

  private async assessReview(product: ContentSourceProductRecord, result?: ResolveDraftResult): Promise<void> {
    if (privateImageContext.getStore()) return;
    try { await this.reviewAssessment?.(product, result); }
    catch { assertImportWorkActive(); logger.warn({ event: 'share.assessment.deferred', sourceProductId: product.id }, 'share.assessment.deferred'); }
  }

  private async restoreBoundImage(product: ContentSourceProductRecord, draft: AiDraftInput, stored?: string | null) {
    if (httpImageUrl(product.image)) return;
    if (httpImageUrl(stored)) return this.copyBoundImage(product, stored);
    const result = await this.resolveDraft({ ...draft, recoverBoundPhoto: true });
    const recovered = result?.discovered;
    if (!result || !recovered || !isAttachableUserDecision(result.decision) ||
        !discoveredDraftMatchesExpectation(recovered, userIdentityExpectation(draft), lineTokensForDraft(draft))) return;
    const permitted = privateImageContext.getStore() ? publicMerchantIdentity(recovered) : recovered;
    if (!permitted?.imageUrl) return;
    if (product.discoveredProductId) {
      const existing = await this.discovered.getById(product.discoveredProductId);
      if (existing?.identityKey === permitted.identityKey) await this.discovered.getOrCreate(permitted);
    }
    await this.copyBoundImage(product, permitted.imageUrl);
  }

  private async copyBoundImage(
    product: ContentSourceProductRecord,
    fallback: string | null | undefined,
  ): Promise<void> {
    if (httpImageUrl(product.image)) return;
    const image = httpImageUrl(fallback);
    if (!image) return;
    await this.sources.bindProductResolution(product.id, {
      catalogProductId: product.catalogProductId,
      discoveredProductId: product.discoveredProductId,
      image,
    });
  }

  private async resolveDraft(draft: AiDraftInput): Promise<ResolveDraftResult | undefined> {
    const expectation = userIdentityExpectation(draft);
    const [result] = await pdpSearchHintsAls.run(expectation, () =>
      this.resolver.resolveForUserImport([draft]),
    );
    return result;
  }

  private async draftForResolve(
    product: ContentSourceProductRecord,
    userImportId?: string,
    commerceCountry?: string | null,
  ): Promise<AiDraftInput> {
    const draft = toUserProductDraft(product, privateImageContext.getStore() === true);
    if (privateImageContext.getStore()) {
      draft.evidence=product.evidence.observation?{observation: product.evidence.observation}:{}; draft.image=null; draft.merchantUrl=null; draft.price=null; draft.currency=null;
    }
    draft.commerceCountry = await this.resolveCommerceCountry({
      userImportId,
      commerceCountry,
    });
    const rawMerchantUrl = product.merchantUrl?.startsWith('http') ? product.merchantUrl : null;
    if (rawMerchantUrl && isQualifyingMerchantSeedUrl(rawMerchantUrl)) {
      draft.creatorSuppliedUrl = true;
    } else if (rawMerchantUrl && isAffiliateOrSocialRedirectUrl(rawMerchantUrl)) {
      logger.info(
        {
          contentSourceProductId: product.id,
          host: (() => {
            try {
              return new URL(rawMerchantUrl).hostname.replace(/^www\./i, '');
            } catch {
              return null;
            }
          })(),
          skippedDiscovery: false,
          reason: 'affiliate_or_social_redirect_not_seed',
        },
        'merchant_discovery.seed_rejected',
      );
    }
    return draft;
  }

  private async catalogHitMatchesExpectation(
    catalogProductId: string,
    expectation: ReturnType<typeof userIdentityExpectation>,
    lineTokens: string[] = [],
  ): Promise<boolean> {
    const product = await this.resolver.getCatalogProduct?.(catalogProductId);
    return catalogMatchesFind(product, expectation, lineTokens);
  }

  private async discoveredMatchesExpectation(
    discoveredProductId: string,
    expectation: ReturnType<typeof userIdentityExpectation>,
    lineTokens: string[] = [],
  ): Promise<boolean> {
    const record = await this.discovered.getById(discoveredProductId);
    if (!record) return false;
    return discoveredRecordMatchesExpectation(record, expectation, lineTokens);
  }

  private async resolveCommerceCountry(input: {
    userImportId?: string;
    commerceCountry?: string | null;
  }): Promise<string> {
    if (input.commerceCountry) {
      return resolveCountryCode({ profile: input.commerceCountry });
    }
    if (input.userImportId && this.userImports.findById && this.userCountry) {
      const row = await this.userImports.findById(input.userImportId);
      if (row?.userId) {
        const profile = await this.userCountry.getCommerceCountry(row.userId);
        return resolveCountryCode({ profile });
      }
    }
    return resolveCountryCode({});
  }

  async fanOutAll(contentSourceId: string): Promise<void> {
    const imports = await this.userImports.listByContentSourceId(contentSourceId);
    for (const row of imports) {
      try {
        await this.fanOutUser({ id: row.id, userId: row.userId, contentSourceId });
      } catch {
        assertImportWorkActive();
        // Durable per-import synchronization retries delivery, not provider extraction.
        logger.warn({ userImportId: row.id }, 'content_source.stash_sync.deferred');
      }
    }
  }

  async fanOutUser(row: {
    id: string;
    userId: string;
    contentSourceId: string | null;
  }): Promise<void> {
    if (!row.contentSourceId || !row.userId) return;
    const source=await this.sources.findById(row.contentSourceId);
    if(source?.ownerId&&source.ownerId!==row.userId)throw new Error('Private image ownership mismatch');
    if (this.userImports.findById) {
      const current = await this.userImports.findById(row.id);
      if (!current || current.userId !== row.userId || current.hiddenAt ||
          current.interestKind==='place' || current.interestNote) return;
    }
    const products = await this.resolutionProducts(row.contentSourceId, source?.mediaKind === 'IMAGE');
    let failed = false;
    for (const product of products) {
      try { await this.attachValidatedBagLine(row, product, source?.mediaKind === 'IMAGE'); }
      catch {
        assertImportWorkActive();
        failed = true;
      }
    }
    if (failed) throw new Error('Stash product delivery incomplete');
  }

  /**
   * The only User-import call to CartService.addItem.
   * Unbound candidates, including rejected seeds and AI fallbacks, are skipped.
   */
  private async attachValidatedBagLine(
    row: { id: string; userId: string; contentSourceId: string | null },
    product: ContentSourceProductRecord,
    privateImage: boolean,
  ): Promise<void> {
    if (product.evidence.refinedFinding===true) return; // The existing private finding owns membership across refinement.
    if (product.evidence.videoIdentityEvidence === 'identifier_only' || !hypothesisMayResolve(product, privateImage) || (privateImage && imageListingOnly(product))) return;
    const item = product.catalogProductId
      ? { catalogProductId: product.catalogProductId }
      : product.discoveredProductId
        ? { discoveredProductId: product.discoveredProductId }
        : null;
    if (!item || !row.userId) return;
    const draft = toUserProductDraft(product, privateImage);
    const expectation = userIdentityExpectation(draft);
    const lineTokens = lineTokensForDraft(draft);
    if (product.catalogProductId) {
      const catalogOk = await this.catalogHitMatchesExpectation(
        product.catalogProductId,
        expectation,
        lineTokens,
      );
      if (!catalogOk) return;
    } else if (product.discoveredProductId) {
      const discoveredOk = await this.discoveredMatchesExpectation(
        product.discoveredProductId,
        expectation,
        lineTokens,
      );
      if (!discoveredOk) return;
    }
    try {
      await this.cart.addItem(row.userId, {
        ...item, automatic: true,
        source: {
          surface: 'USER_IMPORT',
          contentSourceId: row.contentSourceId,
          userImportId: row.id,
        },
      });
    } catch (err) {
      logger.warn(
        {
          err,
          userImportId: row.id,
          contentSourceId: row.contentSourceId,
          contentSourceProductId: product.id,
          catalogProductId: product.catalogProductId,
          discoveredProductId: product.discoveredProductId,
        },
        'content_source.bag.fan_out_failed',
      );
      throw err;
    }
  }
}

function discoveredDraftMatchesExpectation(
  draft: { name: string; brand?: string | null; model?: string | null; category?: string | null; merchantUrl?: string | null; metadata?: Record<string, unknown> },
  expectation: ReturnType<typeof userIdentityExpectation>,
  lineTokens: string[] = [],
): boolean {
  const rows: MerchantEvidence[] = Array.isArray(draft.metadata?.merchant_evidence) ? draft.metadata.merchant_evidence : [];
  const anchor = rows.find(e => e?.state === 'PAGE_VERIFIED' && e.usable && e.pageRead === 'READ'
    && merchantUrlsMatch(e.url, draft.merchantUrl));
  // Recheck the same independent page and indexed evidence used by the resolver.
  // An opaque retailer path must not be scored again as a second product title.
  const identityOk = anchor
    ? qualifyMerchantEvidence(expectation, anchor).state === 'PAGE_VERIFIED'
    : assessProductIdentityCompatibility(expectation, {
        title: draft.name,
        brand: draft.brand,
        model: draft.model,
        merchantUrl: draft.merchantUrl,
        category: draft.category,
      }).ok && !buyUrlContradictsExpectation(expectation, draft.merchantUrl);
  return identityOk && textSupportsProductLine(lineTokens, [draft.name, draft.brand, draft.model, draft.merchantUrl]);
}

function discoveredRecordMatchesExpectation(
  record: DiscoveredProductRecord,
  expectation: ReturnType<typeof userIdentityExpectation>,
  lineTokens: string[] = [],
): boolean {
  return discoveredDraftMatchesExpectation(record, expectation, lineTokens);
}

export function toUserProductDraft(product: ContentSourceProductRecord, privateImage = false): AiDraftInput {
  const imageEvidence = privateImage ? product.evidence.imageIdentityEvidence : product.evidence.videoIdentityEvidence;
  const pair = product.evidence.corroboratedVideoIdentity as {brand?:unknown;model?:unknown} | undefined;
  const corroborated = imageEvidence === 'gemini_visual' && typeof pair?.brand === 'string'
    && typeof pair.model === 'string' && (pair.model === product.evidence.discoveryStyleCode
      || (!product.evidence.discoveryStyleCode && (product.brand?.toLowerCase() === pair.brand.toLowerCase()
        || (product.model?.toLowerCase() === pair.model.toLowerCase() &&
          product.evidence.discoverySpokenName === pair.brand+' '+pair.model))))
    && (!product.brand || product.brand.toLowerCase() === pair.brand.toLowerCase())
    && (!product.model || product.model.toLowerCase() === pair.model.toLowerCase())
    ? {brand:pair.brand,model:pair.model} : undefined;
  const groundedName = imageEvidence === 'grounded_name'
    ? observationFromEvidence(product.evidence)?.visibleName
    : null;
  return {
    draftId: product.id,
    externalId: product.externalId,
    name: groundedName ?? product.name,
    brand: product.brand || corroborated?.brand || null,
    model: groundedName ? null : product.model || corroborated?.model || null,
    ...(groundedName || imageEvidence === 'gemini_visual' || imageEvidence === 'identifier_only' || imageEvidence === 'visual_brand' || imageEvidence === 'package_label_lookup' || imageEvidence === 'visual_hypothesis'
      ? { requireMerchantPage: true } : {}),
    category: resolvePersistableCategory(product.category) ?? product.category,
    confidence: product.confidence ?? 0.5,
    merchantUrl: product.merchantUrl,
    image: product.image,
    price: product.price,
    currency: product.currency,
    sources: product.sources,
    evidence: product.evidence,
  };
}

// Only change work order on oversubscribed batches. Persisted display order is untouched.
export function prioritizeMerchantReads<T extends Pick<ContentSourceProductRecord,'brand'|'model'|'evidence'|'merchantUrl'>>(products:T[]) {
  const score=(p:T)=>{
    const identifiers=observationFromEvidence(p.evidence)?.identifiers??[];
    return Number(identifiers.some(id=>id.scheme==='gtin'||(id.scheme==='mpn'&&p.brand)))*4+
      Number(Boolean(p.brand&&p.model))*2+Number(Boolean(p.merchantUrl));
  };
  // Spend scarce reads on distinct, missing-photo models before repeat
  // mentions at the same confidence. Never discard a variant or change display order.
  const seen=new Set<string>();
  return products.map(p=>{
    const key=p.brand && p.model ? JSON.stringify([p.brand.trim().toLowerCase(),p.model.trim().toLowerCase()]) : '';
    const repeat=Boolean(key && seen.has(key));
    if(key)seen.add(key);
    return {p,rank:score(p),repeat,hasImage:Boolean('image' in p && p.image)};
  }).sort((a,b)=>b.rank-a.rank || Number(a.hasImage)-Number(b.hasImage) ||
    Number(a.repeat)-Number(b.repeat)).map(row=>row.p);
}


// Drain all siblings before propagating an error so a failed job never
// releases its lease while a merchant write is still outstanding.
export async function resolveFindBatch<T>(rows:T[],parallel:boolean,resolve:(row:T)=>Promise<void>){
  if(!parallel){for(const row of rows)await resolve(row);return;}
  const width=videoVersion.getStore()==='v2'?3:2;
  for(let i=0;i<rows.length;i+=width){
    const results=await Promise.allSettled(rows.slice(i,i+width).map(async row=>resolve(row)));
    for(const result of results)if(result.status==='rejected')throw result.reason;
  }
}
