import { verifiedOfferPhotos } from '../../product-observation/verifiedPhoto';
import { boundPhotos, modelPhotos, type PhotoRequest } from '../../product-observation/modelPhoto';
import { productPhotoUrl } from '../../product-observation/productPhoto';
import {PlaceService} from '../../place/PlaceService';
import {SupabasePlaceRepository} from '../../place/SupabasePlaceRepository';
import {permittedRepresentative} from '../../product-observation/representativeImage';
import { selectFindTarget } from '../share/intentRanking';
import {logger} from '../../logger';
import type {PrivateFinding, SavedFindingDestinations, SavedMerchantListing} from './contract';
import {discoveryDestination} from '../../shopping/discoveryDestination';
import {resolveCountryCode} from '../../merchant-pricing/country';
import {SupabaseUserRepository} from '../../user/SupabaseUserRepository';
import {isGeographyOnly} from '../../place/placeClassification';
import {sourceRefinements,samePlaceMention,type PlaceMentionIdentity} from '../../place/placeMentionDedupe';
import type {FindPlace} from './contract';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ShareError, uuid } from '../share/contracts';
import { parseHistoryCursor } from '../share/history';
import { readFindOutcome, readFindCounts } from './contract';

import type { FindItem, FindDetail, FindPage, FindCounts, FindBatch, FindSourceSummaryPage, FindSourceResultPage } from './contract';
export type { FindItem, FindDetail, FindPage, FindCounts, FindBatch } from './contract';

export function findId(id: unknown): string {
  if (typeof id !== 'string' || !uuid.test(id)) throw new ShareError('find_not_found', 404);
  return id;
}
export function findBatchIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 100 || value.some(id => typeof id !== 'string' || !uuid.test(id))) throw new ShareError('invalid_find_ids');
  return [...new Set(value as string[])];
}
function item(value: unknown): FindItem {
  if (!value || typeof value !== 'object' || !uuid.test(String((value as FindItem).id))) throw new ShareError('find_unavailable', 503);
  const row = value as FindItem;
  return { ...row, outcome: readFindOutcome(row.outcome) };
}

type MarketProvider = {country:string;merchant:string};
type CountryReader = () => Promise<string>;

// The source name can be just a product type even when extraction stored a brand.
function findingDisplayTitle(title: string, rawBrand?: string, model?: string): string {
  const brand = rawBrand && rawBrand.length <= 80 && !/[<>@]|https?:|www\./i.test(rawBrand) ? rawBrand.trim() : '';
  const words = (value: string) => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
  const label = words(brand);
  const line = model?.trim();
  const contains = (text: string, part: string) => (' ' + words(text) + ' ').includes(' ' + words(part) + ' ');
  const named = line && line.length <= 100 && !/[<>@]|https?:|www\./i.test(line) && !contains(title, line)
    ? (brand && contains(title, brand) ? title + ' ' + line : line + ' ' + title) : title;
  return !label || contains(named, brand) ? named : brand + ' ' + named;
}

export class FindQueryService {
  constructor(private readonly db: SupabaseClient) {}
  private async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const signal = AbortSignal.timeout(25_000);
    const indexed = (name === 'find_query' && args.p_mode !== 'batch')
      || name === 'find_query_by_source' || name === 'find_query_by_source_kind';
    let reply = await this.db.rpc(name, indexed ? {...args,p_index:true} : args).abortSignal(signal);
    // Older deployments still provide the exact read-only signature.
    if (indexed && reply.error?.code === 'PGRST202') {
      reply = await this.db.rpc(name,args).abortSignal(signal);
    }
    const {data,error} = reply;
    if (error) {
      if (error.code === 'P0002') throw new ShareError('find_not_found', 404);
      if (error.code === '23514') throw new ShareError('find_result_unavailable', 409);
      throw new ShareError('find_unavailable', 503);
    }
    if (data == null) throw new ShareError('find_unavailable', 503);
    return data as T;
  }
  private async providerCountry(userId:string, read?:CountryReader) {
    if (read) return read();
    const user = await new SupabaseUserRepository(this.db).getById(userId);
    return resolveCountryCode({profile:user?.country,deviceLocale:typeof user?.extensions?.shoppingLocale==='string'?user.extensions.shoppingLocale:user?.language});
  }
  private async projectProviders<T>(userId:string, rows:(T & {marketProviders?:MarketProvider[]})[], read?:CountryReader) {
    const country = rows.some(row => row.marketProviders?.length) ? await this.providerCountry(userId, read) : undefined;
    return rows.map(({marketProviders,...row}) => ({
      ...row, merchantProviders:[...new Set(marketProviders?.filter(p=>p.country===country).map(p=>p.merchant))],
    }));
  }
  private async historyItems(userId: string, rows: unknown[], country?: CountryReader): Promise<FindItem[]> {
    const items = rows.map(item);
    const importIds = items.filter(row => row.contentSourceId && (row.outcome.foundProducts + row.outcome.savedProducts + (row.outcome.discoveryProducts ?? 0)) > 0).map(row => row.id);
    let merchants: Record<string, string[]> = {};
    if (importIds.length) {
      try {
        merchants = await this.rpc('find_history_merchants', {
          p_user: userId, p_ids: importIds, p_country: await this.providerCountry(userId, country),
        });
      } catch {
        logger.warn({event:'find.history.merchant_preview_unavailable'}, 'Merchant preview unavailable');
      }
    }
    return items.map(row => {
      const providers = new Set(merchants[row.id]);
      if (row.outcome.savedPlaces > 0) providers.add('google.com');
      return {...row, merchantProviders: [...providers]};
    });
  }
  async list(userId: string, query: { cursor?: unknown; limit?: unknown; filter?: unknown; source?: unknown; savedKind?: unknown } = {}, country?: CountryReader): Promise<FindPage> {
    const limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || (query.limit !== undefined && typeof query.limit !== 'string' && typeof query.limit !== 'number')) throw new ShareError('invalid_limit');
    const filter = query.filter ?? 'all';
    if (!['all','processing','completed','attention','saved'].includes(String(filter)) || typeof filter !== 'string') throw new ShareError('invalid_filter');
    const source = query.source;
    if (source !== undefined && (typeof source !== 'string' || !['all','image','instagram','youtube','web'].includes(source))) throw new ShareError('invalid_source');
    const savedKind = query.savedKind ?? 'all';
    if (typeof savedKind !== 'string' || !['all','product','place'].includes(savedKind)) throw new ShareError('invalid_saved_kind');
    const after = parseHistoryCursor(query.cursor);
    const scoped = (source && source !== 'all') || savedKind !== 'all';
    const result = await this.rpc<{ items: unknown[]; cursor: unknown; counts: FindCounts }>(savedKind !== 'all' ? 'find_query_by_source_kind' : scoped ? 'find_query_by_source' : 'find_query', {
      p_user: userId, ...(scoped ? { p_source: source ?? 'all', ...(savedKind !== 'all' ? { p_saved_kind: savedKind } : {}) } : { p_mode: 'list' }),
      p_limit: limit, p_filter: filter, p_before: after?.created_at ?? null, p_before_id: after?.id ?? null,
    });
    return { items: await this.historyItems(userId, result.items, country), nextCursor: result.cursor ? Buffer.from(JSON.stringify(result.cursor)).toString('base64url') : null, counts: readFindCounts(result.counts) };
  }
  async sourceSummaries(userId: string, query: { kind?: unknown; cursor?: unknown; limit?: unknown } = {}, country?:CountryReader): Promise<FindSourceSummaryPage> {
    const kind = query.kind ?? 'product', limit = query.limit === undefined ? 20 : Number(query.limit);
    if (kind !== 'product' && kind !== 'place') throw new ShareError('invalid_source_kind');
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ShareError('invalid_limit');
    const after = parseHistoryCursor(query.cursor);
    const result = await this.rpc<{ items: FindSourceSummaryPage['items']; cursor: unknown }>('find_source_summaries', {
      p_user: userId,p_kind: kind,p_limit: limit,p_before: after?.created_at ?? null,p_before_id: after?.id ?? null });
    const items = await this.projectProviders(userId,result.items,country);
    for (const row of items) if (row.savedPlaces) row.merchantProviders.push('google.com');
    return { items, nextCursor: result.cursor ? Buffer.from(JSON.stringify(result.cursor)).toString('base64url') : null };
  }
  async sourceResults(userId: string, id: string, query: { cursor?: unknown; limit?: unknown; previews?:unknown } = {}, country?:CountryReader): Promise<FindSourceResultPage> {
    const limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ShareError('invalid_limit');
    let after: string | null = null;
    if (query.cursor !== undefined) {
      if (typeof query.cursor !== 'string' || query.cursor.length > 200) throw new ShareError('invalid_cursor');
      try { const parsed = JSON.parse(Buffer.from(query.cursor,'base64url').toString());
        if (!parsed || typeof parsed.key !== 'string' || !/^(?:place:[0-9a-f-]{36}|product:[cdf]:[0-9a-f-]{36})$/.test(parsed.key)) throw Error();
        after = parsed.key;
      } catch { throw new ShareError('invalid_cursor'); }
    }
    const result = await this.rpc<{ items: FindSourceResultPage['items']; cursor: string | null }>('find_source_results', {
      p_user:userId,p_import:findId(id),p_limit:limit,p_after:after });
    let market:string|undefined;
    if (result.items.some(row=>row.kind==='product' && 'listingActions' in row.result && row.result.listingActions?.length)) {
      market = await this.providerCountry(userId,country);
      for (const row of result.items) if (row.kind==='product' && 'listingActions' in row.result)
        row.result.listingActions = row.result.listingActions?.filter(action=>action.country===market);
    }
    const cards=result.items.flatMap(row=>row.kind==='product' && 'id' in row.result ? [row.result] : []);
    const enriched=await this.representativePhotos(cards,market);
    cards.forEach((card,i)=>Object.assign(card,enriched[i]));
    const kept=new Set((await this.visiblePlaces(result.items.filter(r=>r.kind==='place').map(r=>r.result as FindPlace))).map(p=>p.id));
    let placePreviews:FindSourceResultPage['placePreviews'];
    if(query.previews==='1' && kept.size){
      try {
        const ids=await this.rpc<string[]>('find_source_preview_save_ids',{p_user:userId,p_import:id,p_results:[...kept]});
        placePreviews=await new PlaceService(new SupabasePlaceRepository(this.db)).listForUser(userId,undefined,ids);
      }catch{logger.warn({pageSize:kept.size},'find.source_preview.unavailable');}
    }
    return { ...(placePreviews?{placePreviews}:{}),items: result.items.filter(row=>row.kind!=='place'||kept.has(row.result.id)),nextCursor:result.cursor ? Buffer.from(JSON.stringify({key:result.cursor})).toString('base64url') : null };
  }
  async resolveListing(userId:string,importId:string,productId:string,actionId:string,country:string):Promise<{url:string}> {
    if (!/^[a-f0-9]{64}$/.test(actionId)) throw new ShareError('listing_not_found',404);
    const {data,error} = await this.db.rpc('find_product_shopping_action',{p_user:userId,p_import:findId(importId),
      p_product:findId(productId),p_id:actionId,p_country:country}).abortSignal(AbortSignal.timeout(5000));
    if(error) throw new ShareError('find_unavailable',503);
    logger.info({event:'find.offers.open',draftId:productId,market:country,resolved:Boolean(data?.url)},'find.offers.open');
    if(!data?.url) throw new ShareError('listing_not_found',404);
    return {url:data.url};
  }
  async findingShopping(userId: string, productId: string, readCountry?: CountryReader): Promise<SavedFindingDestinations> {
    const country = await this.providerCountry(userId, readCountry);
    const { data, error } = await this.db.rpc('find_saved_shopping_options', {
      p_user: userId, p_product: findId(productId), p_country: country,
    }).abortSignal(AbortSignal.timeout(5000));
    if (error) throw new ShareError('shopping_unavailable', 503);
    if (!data) throw new ShareError('finding_not_found', 404);
    const listings: SavedMerchantListing[] = data.listings;
    const url = listings[0]?.url ?? discoveryDestination({ name: data.title, brand: data.brand, country })?.url;
    if (!url) throw new ShareError('shopping_unavailable', 404);
    return { url, listings };
  }
  async removeFinding(userId:string,productId:string){await this.db.rpc('private_product_finding_remove',{p_user:userId,p_product:findId(productId)}).throwOnError();return {ok:true};}
  private async representativePhotos<T extends PhotoRequest>(rows:T[],country?:string) {
    const misses=new Map<string,string>();
    const [similar, models, bound, offers] = await Promise.all([
      this.similarPhotos(rows), modelPhotos(this.db, rows, misses), boundPhotos(this.db, rows), verifiedOfferPhotos(this.db, rows, country),
    ]);
    return similar.map(row => {
      const imageUrl = row.imageUrl ? productPhotoUrl(row.imageUrl) : bound.get(row.identityKey ?? '') ?? offers.get(row.id) ?? null;
      const reference = models.get(row.id);
      if(!imageUrl && !reference && !('similarImage' in row && row.similarImage))
        logger.info({event:'find.photo.missing',draftId:row.id,reason:misses.get(row.id)??'no_verified_asset'},'find.photo.missing');
      return reference && reference !== imageUrl ? {...row, imageUrl, similarImage:reference} : {...row, imageUrl};
    });
  }
  private async similarPhotos<T extends PhotoRequest>(rows:T[]) {
    const unresolved = rows.filter(row=>!row.imageUrl && !row.identityKey && !row.exact);
    if(!unresolved.length || !process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS?.trim()) return rows;
    // IDs are from the preceding owner-authorized read. This optional projection
    // can fail without dropping the private finding or delaying provider work.
    const images=new Map<string,string>();
    try {
      const {data}=await this.db.from('content_source_products').select('id,match_assessment')
        .in('id',unresolved.slice(0,100).map(row=>row.id)).abortSignal(AbortSignal.timeout(450));
      for(const p of data??[]) {
        const candidate=p.match_assessment?.representativeImage;
        const uri=permittedRepresentative(candidate?.uri);
        if(candidate?.role==='similar' && uri) images.set(p.id,uri);
      }
    } catch { /* Artwork and authorized frames remain available. */ }
    return rows.map(row=>images.has(row.id)?{...row,similarImage:images.get(row.id)}:row);
  }
  private async savedPhotos(userId:string, rows:PrivateFinding[], country?:CountryReader) {
    let market:string|undefined;
    const projected=await this.projectProviders(userId,rows,async()=>market=await this.providerCountry(userId,country));
    return this.representativePhotos(projected,market);
  }
  async privateFindingPage(userId:string,ids:string[],country:CountryReader):Promise<PrivateFinding[]> {
    if (!ids.length) return [];
    const rows = await this.rpc<PrivateFinding[]>('stash_finding_page_read', {p_user:userId,p_ids:ids});
    return this.savedPhotos(userId,rows,country);
  }
  async privateFindings(userId:string,country?:CountryReader):Promise<PrivateFinding[]> {
    const rows = await this.rpc<PrivateFinding[]>('private_product_findings_read', { p_user: userId });
    if (!rows.length) return rows;
    const { data } = await this.db.from('private_product_findings').select('source_product_id,saved_at')
      .eq('user_id', userId).is('removed_at', null).abortSignal(AbortSignal.timeout(5_000));
    const timestamps = new Map(data?.map(row => [row.source_product_id, row.saved_at]));
    return this.savedPhotos(userId,rows.map(row => ({ ...row, addedAt: timestamps.get(row.id) })),country);
  }
  async saveFinding(userId:string,importId:string,productId:string,saved:boolean) {
    return this.rpc('private_product_finding_save',{p_user:userId,p_import:findId(importId),p_product:findId(productId),p_saved:saved});
  }
  async counts(userId: string): Promise<FindCounts> {
    return readFindCounts((await this.rpc<{ counts: FindCounts }>('find_query', { p_user: userId, p_mode: 'counts' })).counts);
  }
  async batch(userId: string, value: unknown, country?: CountryReader): Promise<FindBatch> {
    const ids = findBatchIds(value);
    const result = await this.rpc<{ items: unknown[] }>('find_query', { p_user: userId, p_mode: 'batch', p_ids: ids });
    const items = await this.historyItems(userId, result.items, country), found = new Set(items.map(row => row.id));
    return { items, unavailableIds: ids.filter(id => !found.has(id)) };
  }
  async detail(userId: string, id: string, country?: string | (()=>Promise<string>)): Promise<FindDetail> {
    const result = await this.rpc<Omit<FindDetail,'products'> & {products:Array<FindDetail['products'][number] & {offerMarkets?:Record<string,string>;discoverySeed?:{brand?:string;model?:string;attributes?:unknown[]}}>}>('find_detail', { p_user: userId, p_import: findId(id) });
    if (result.intent?.kind==='place') { result.products=[]; result.savedSuggestions=[]; }
    if (result.intent?.kind==='product') result.places=[];
    const productsWithTitles = result.products.map(p => {
      if (p.identityKey) return p;
      const seed = p.discoverySeed;
      let title = findingDisplayTitle(p.title, seed?.brand, seed?.model);
      if (title === p.title && !seed?.brand && !seed?.model && p.observation?.productType?.toLowerCase() === title.toLowerCase()) {
        // Enrich generic labels with observed colours only. Free-form OCR and
        // scene descriptions must never become a public search query.
        const colour = p.observation.attributes?.find(a => a.attribute === 'colour' && a.origin === 'observed')?.value;
        if (colour && /^(?:(?:black|white|brown|silver|gold|red|orange|yellow|green|blue|purple|pink|grey|gray|beige)(?:(?: and |[-/ ])|$)){1,4}$/i.test(colour)) {
          title = colour.charAt(0).toUpperCase()+colour.slice(1)+' '+title;
        }
      }
      return {...p,title};
    });
    const unresolved = productsWithTitles.filter(p => !p.identityKey);
    const destinations = new Map<string, ReturnType<typeof discoveryDestination>>();
    let shoppingCountry:string|undefined;
    if (unresolved.length || result.products.some(p=>p.listingActions?.length || Object.keys(p.offerMarkets ?? {}).length)) {
      const user = country ? null : await new SupabaseUserRepository(this.db).getById(userId);
      shoppingCountry = (typeof country==='function'?await country():country) ?? resolveCountryCode({profile:user?.country,deviceLocale:typeof user?.extensions?.shoppingLocale==='string'?user.extensions.shoppingLocale:user?.language});
      for (const product of unresolved) destinations.set(product.id,discoveryDestination({name:product.title,brand:product.discoverySeed?.brand,evidence:{attributes:product.discoverySeed?.attributes??[]},country:shoppingCountry}));
    }
    const needsMarket = (markets?:Record<string,string>) => Boolean(shoppingCountry && markets && Object.keys(markets).length
      && (!markets[shoppingCountry] || markets[shoppingCountry]==='expired'));
    if(result.products.some(p=>needsMarket(p.offerMarkets))) {
      const {error}=await this.db.rpc('find_request_market',{p_user:userId,p_import:id,p_country:shoppingCountry});
      if(error) logger.warn({event:'find.market_request_unavailable'}, 'Market enrichment unavailable');
    }
    const [places,products] = await Promise.all([this.visiblePlaces(result.places),this.representativePhotos(productsWithTitles,shoppingCountry ?? undefined)]);
    // Keep every owner-authorized source ID available for membership and retry.
    const target=selectFindTarget(result.products,places,result.intent?.note??null);
    return { ...result, ...item(result), noteTarget:target.closest, noteTies:target.tied,products:products.map(({discoverySeed,offerMarkets,...p})=>({...p,
      offersPending:needsMarket(offerMarkets) || offerMarkets?.[shoppingCountry ?? '']==='pending',
      listingActions:p.listingActions?.filter(a=>a.country===shoppingCountry),
      discovery:p.identityKey?null:destinations.get(p.id)??null})),places };
  }
  private async visiblePlaces(rows:FindPlace[]):Promise<FindPlace[]> {
    if(!rows.length)return rows;
    const metadata=new Map<string,PlaceMentionIdentity>();
    const mapsLinks=new Map<string,string>();
    const providers=new Map<string,string>();
    // IDs originate exclusively from the user-authorized RPC result.
    if(typeof this.db.from==='function') {
      const {data,error}=await this.db.from('content_source_places').select('id,extracted_name,category,locality,city,region,country,mentioned_address,evidence,places(maps_url,provider)').in('id',rows.map(r=>r.id));
      if(error)throw new ShareError('find_unavailable',503);
      for(const row of data??[]) {
        metadata.set(row.id,{...row,name:row.extracted_name,mentionedAddress:row.mentioned_address});
        const destination=Array.isArray(row.places)?row.places[0]:row.places;
        if(destination?.provider==='osm'||destination?.provider==='overture')providers.set(row.id,destination.provider);
        const maps=destination?.maps_url;
        if(typeof maps==='string' && /^https:\/\/(?:maps\.google\.com\/|www\.google\.com\/maps(?:\/|\?)|maps\.app\.goo\.gl\/)/i.test(maps)) mapsLinks.set(row.id,maps);
      }
    }
    const refinements=sourceRefinements(rows.filter(r=>!r.placeId),r=>metadata.get(r.id)??r);
    const out:FindPlace[]=[];
    for(const row of rows) {
      const fields=metadata.get(row.id)??row;
      if(isGeographyOnly(fields) || (refinements.has(row) && refinements.get(row)!==row))continue;
      if(out.some(other=>row.placeId?other.placeId===row.placeId:!other.placeId&&samePlaceMention(metadata.get(other.id)??other,fields)))continue;
      out.push(providers.has(row.id)?{...row,provider:providers.get(row.id)}:
        mapsLinks.has(row.id)?{...row,mapsUrl:mapsLinks.get(row.id)}:row);
    }
    return out;
  }
  async resultAction(userId: string, id: string, kind: 'product' | 'place', resultId: string, restore: boolean, expectedIdentity?: unknown, candidateKey?: string): Promise<{ ok: true; saved: boolean }> {
    if (kind === 'product' && (typeof expectedIdentity !== 'string' || !/^[cd]:/.test(expectedIdentity) || !uuid.test(expectedIdentity.slice(2)))) throw new ShareError('invalid_product_identity');
    return this.rpc('find_result_action', { p_user: userId, p_import: findId(id), p_kind: kind, p_result: findId(resultId), p_restore: restore, p_expected: expectedIdentity ?? null, p_candidate: candidateKey ?? null });
  }
}
