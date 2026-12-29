import {assertImportWorkActive} from '../../user-import/workContext';
import {permittedRepresentative} from '../../product-observation/representativeImage';
import { addResource,localEvent } from '../../finops/meter';
import { meteredFetch } from '../../finops/providers';
import {getPdpSearchHints} from './pdpSearchHints';
import {normalizeCountryCode} from '../../merchant-pricing/country';
import {skipUnavailableProvider,shareMerchantRead,videoConsumer,admitProductRequest,productRequestTimeout,productBudget} from '../budget';
import { ingestLog } from '../../pipeline/ingestLog';
import type { SearchCandidate, SearchResult } from '../domain/types';
import type { SearchCandidateCache } from '../interfaces/CatalogRepository';
import type { ProductSearchProvider } from '../interfaces/ProductSearchProvider';
import { classifyHttpError, classifyNetworkError, hostLooksLikePdp } from './searchUtils';

const SERPER_SEARCH_URL = 'https://google.serper.dev/search';
const DEFAULT_NUM = 8;

type SerperOrganicItem = {
  title?: string;
  link?: string;
  snippet?: string;
  position?: number;
  imageUrl?: string;
  thumbnailUrl?: string;
};

type SerperSearchBody = {
  organic?: SerperOrganicItem[];
};

/**
 * Serper Google Search provider for Product Intelligence.
 * Drop-in ProductSearchProvider — maps organic hits to SearchCandidate only.
 */
export class SerperSearchProvider implements ProductSearchProvider {
  readonly name = 'serper';

  constructor(
    private readonly apiKey: string,
    private readonly cache?: SearchCandidateCache,
    private readonly ttlMs = 168 * 3600_000,
    private readonly num = DEFAULT_NUM,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(query: string): Promise<SearchResult> {
    const country=normalizeCountryCode(getPdpSearchHints().commerceCountry);
    return shareMerchantRead(this,'searches',JSON.stringify([country,query.trim()]),
      ()=>this.lookup(query,country),result=>result.kind==='Succeeded');
  }

  private async lookup(query:string,country:ReturnType<typeof normalizeCountryCode>):Promise<SearchResult>{
    const q = query.trim().toLowerCase()+(country?` [country:${country}]`:'');
    if (!query.trim()) {
      return { kind: 'Succeeded', candidates: [], provider: this.name };
    }

    if (this.cache) {
      const cached = await this.cache.get(q, this.name).catch(error=>{
        if(!videoConsumer())throw error;
        assertImportWorkActive();
        addResource('find_search_cache_read_error');
        return null;
      });
      await localEvent('merchant_search_cache',{hit:cached ? 1 : 0});
      if (cached) {
        ingestLog('info', 'search.provider.cache_hit', {
          svc: 'product-intelligence',
          provider: this.name,
          queryLen: q.length,
          candidateCount: cached.length,
        });
        return { kind: 'Succeeded', candidates: cached, provider: this.name };
      }
    }

    if(skipUnavailableProvider(this)){
      addResource('find_search_skipped_unavailable');
      return {kind:'Failed',errorKind:'quota',message:'provider_unavailable_for_find',provider:this.name};
    }
    if (!this.apiKey) {
      ingestLog('warn', 'search.provider.failed', {
        svc: 'product-intelligence',
        provider: this.name,
        errorKind: 'auth',
        message: 'SERPER_API_KEY not configured',
      });
      return {
        kind: 'Failed',
        errorKind: 'auth',
        message: 'SERPER_API_KEY not configured',
        provider: this.name,
      };
    }

    ingestLog('info', 'search.provider.request', {
      svc: 'product-intelligence',
      provider: this.name,
      queryLen: q.length,
      num: this.num,
    });

    if (!admitProductRequest('searches')) return {kind:'Failed',errorKind:'quota',message:'product_budget_exhausted',provider:this.name};
    let res: Response;
    try {
      res = await meteredFetch(this.fetchImpl, 'serper', 'merchant_search', 'query')(SERPER_SEARCH_URL, {
        method: 'POST',
        headers: {
          'X-API-KEY': this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query.trim(), num: this.num, ...(country?{gl:country.toLowerCase()}: {}) }),
        signal: AbortSignal.timeout(productRequestTimeout(12_000)),
      });
    } catch (e) {
      const msg = (e as Error).message || 'network';
      const errorKind = classifyNetworkError(msg);
      ingestLog('warn', 'search.provider.failed', {
        svc: 'product-intelligence',
        provider: this.name,
        errorKind,
        message: msg.slice(0, 200),
      });
      return { kind: 'Failed', errorKind, message: msg.slice(0, 200), provider: this.name };
    }

    if (!res.ok) {
      const errorKind = classifyHttpError(res.status);
      if([401,403,429].includes(res.status))skipUnavailableProvider(this,true);
      const message = `Serper HTTP ${res.status}`;
      ingestLog('warn', 'search.provider.failed', {
        svc: 'product-intelligence',
        provider: this.name,
        errorKind,
        httpStatus: res.status,
        message,
      });
      return { kind: 'Failed', errorKind, message, provider: this.name };
    }

    let body: SerperSearchBody;
    try {
      body = (await res.json()) as SerperSearchBody;
    } catch {
      ingestLog('warn', 'search.provider.failed', {
        svc: 'product-intelligence',
        provider: this.name,
        errorKind: 'unknown',
        message: 'Serper JSON parse failed',
      });
      return {
        kind: 'Failed',
        errorKind: 'unknown',
        message: 'Serper JSON parse failed',
        provider: this.name,
      };
    }

    const organic = body.organic ?? [];
    const candidates: SearchCandidate[] = [];
    let filteredOut = 0;
    for (const item of organic) {
      const link = item.link?.trim();
      if (!link || !hostLooksLikePdp(link, item.title, item.snippet)) {
        filteredOut += 1;
        continue;
      }
      let merchant: string | null = null;
      try {
        merchant = new URL(link).hostname.replace(/^www\./, '');
      } catch {
        merchant = null;
      }
      const position = typeof item.position === 'number' ? item.position : candidates.length + 1;
      const thumbnail=productBudget.getStore()?.consumer
        ? permittedRepresentative(item.imageUrl) ?? permittedRepresentative(item.thumbnailUrl) : null;
      candidates.push({
        ...(thumbnail && {displayThumbnail:thumbnail}),
        merchant,
        merchantUrl: link,
        title: (item.title ?? '').trim() || merchant || 'Product',
        snippet: item.snippet?.trim() || null,
        image: null,
        score: Math.max(0.45, 0.85 - (position - 1) * 0.05),
      });
    }

    if (this.cache) {
      await this.cache.set(q, this.name, candidates, this.ttlMs).catch(error=>{
        if(!videoConsumer())throw error;
        assertImportWorkActive();
        addResource('find_search_cache_write_error');
      });
    }

    ingestLog('info', 'search.provider.succeeded', {
      svc: 'product-intelligence',
      provider: this.name,
      organicCount: organic.length,
      candidateCount: candidates.length,
      filteredOut,
    });

    return { kind: 'Succeeded', candidates, provider: this.name };
  }
}
