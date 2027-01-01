import { merchantPhoto } from '../product-observation/verifiedPhoto';
import { privateImageContext } from '../user-import/media/privacy';
import { cleanSpecs } from '../product-intelligence/enrichment/productFacts';
import { productBudget } from '../product-intelligence/budget';
import { videoVersion } from '../stages/findVideoPolicy';
import { getPdpSearchHints } from '../product-intelligence/search/pdpSearchHints';
import type {ProductAttribute} from '../product-observation/contract';
import {countryCodeForEvidence} from '../merchant-pricing/country';
/** Facts read from the fetched merchant page, never from extraction/search hints. */
export type MerchantPageEvidence = {
  referencePageSingleProduct?: boolean;
  reference?: {title:string;image:string|null;description:string|null};
  hasProductJsonLd: boolean;
  attributes?:ProductAttribute[];
  countryAvailability?:import('../shopping/countrySuitability').CountryAvailability;
  soldOut?: boolean;
  sku?: string;
  model?: string;
  /** Additional same-page evidence, consumed only by Find v2. */
  findModel?: string;
  findImage?:string;
  findSpecs?:Record<string,string>;
  findHeading?: string;
  brand?: string;
  name?: string;
  gtin?: string;
  mpn?: string;
  hasAddToCart: boolean;
  editorialScorePage?: boolean;
};

/** Keep Product schema evidence even when Offer/price is absent. Ambiguous
 * multi-product documents are not evidence for a particular merchant URL. */
export function readMerchantPageEvidence(html: string, pageUrl: string, includeReference = false): MerchantPageEvidence {
  const empty: MerchantPageEvidence = { hasProductJsonLd: false, hasAddToCart: false };
  if (/captcha|robot check|verify (?:that )?you(?:'re| are) human|access denied/i.test(html.slice(0, 20000))) return empty;
  const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim().replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").slice(0, 240) : undefined;
  const nodes: Record<string, unknown>[] = [];
  const visit = (value: unknown, depth = 0): void => {
    if (depth > 12 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(item => visit(item, depth + 1)); return; }
    const row = value as Record<string, unknown>;
    if ([row['@type']].flat().some(type => type === 'Product' || type === 'IndividualProduct')) nodes.push(row);
    if (row['@graph']) visit(row['@graph'], depth + 1);
    if (row.mainEntity) visit(row.mainEntity, depth + 1);
  };
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(match[1]!)); } catch { /* Malformed markup adds no evidence. */ }
  }
  const sameUrl = (raw: unknown) => {
    try { const a = new URL(String(raw), pageUrl), b = new URL(pageUrl); return a.origin === b.origin && a.pathname.replace(/\/$/, '') === b.pathname.replace(/\/$/, ''); }
    catch { return false; }
  };
  const matching = nodes.filter(row => row.url && sameUrl(row.url));
  const product = matching.length === 1 ? matching[0] : nodes.length === 1 && (!nodes[0]!.url || sameUrl(nodes[0]!.url)) ? nodes[0] : undefined;
  const attributes:ProductAttribute[]=[];
  const keys:Record<string,string>={flavour:'flavour',flavor:'flavour',color:'colour',colour:'colour',material:'material',size:'size',weight:'net_quantity',netweight:'net_quantity',volume:'net_quantity',packcount:'pack_count',numberofitems:'pack_count',capacity:'capacity'};
  const claim=(label:string,value:unknown)=>{const key=keys[label.toLowerCase().replace(/[^a-z]/g,'')];const raw=text(value);if(key&&raw)attributes.push({attribute:key,value:raw,origin:'source_text'});};
  for(const key of Object.keys(keys))if(product?.[key]!==undefined)claim(key,product[key]);
  for(const prop of [product?.additionalProperty].flat())if(prop&&typeof prop==='object'){
    const row=prop as Record<string,unknown>;if(typeof row.name==='string')claim(row.name,row.value);
  }
  const brand = product?.brand;
  // Avoid unrelated carousel products, review bodies and ambiguous specification tables.
  const findFacts = () => {
    if (getPdpSearchHints().visualMerchantPolicy !== 2) return {};
    const plain = (value:string) => text(value.replace(/<[^>]*>/g, ' ').replace(/\s+/g,' '));
    const headings = [...html.matchAll(/<h1\b[^>]*>([\s\S]{1,800}?)<\/h1>/gi)];
    const unambiguous = !nodes.length || !!product;
    const findHeading = unambiguous && headings.length === 1 ? plain(headings[0][1]) : undefined;
    const models = new Set<string>();
    const addModel = (value: unknown) => { const v = text(value); if (v && v.length <= 80) models.add(v); };
    if (product?.model && typeof product.model === 'object') addModel((product.model as Record<string,unknown>).name);
    for (const prop of [product?.additionalProperty].flat()) {
      const entry = prop as Record<string,unknown> | undefined;
      if (/^model(?: name)?$/i.test(String(entry?.name))) addModel(entry?.value);
    }
    if (findHeading) {
      for (const row of html.matchAll(/<t[hd]\b[^>]*>\s*Model(?: Name)?\s*<\/t[hd]>\s*<td\b[^>]*>([^<]{1,80})<\/td>/gi)) addModel(row[1]);
    }
    const findModel = models.size === 1 ? [...models][0] : undefined;
    return {...(findHeading && {findHeading}), ...(findModel && {findModel})};
  };
  const productDetails = () => {
    if (videoVersion.getStore() !== 'v2' || !productBudget.getStore()?.consumer || privateImageContext.getStore()) return {};
    if (!product) return nodes.length ? {} : {findSpecs:{}};
    const images = [product.image].flat().slice(0,8);
    const specs = cleanSpecs([product.additionalProperty].flat().slice(0,48).map(prop => {
      const row=prop as Record<string,unknown>|undefined;
      return [row?.name,row?.value];
    }));
    for(const entry of images){
      const image=nodeImage(entry);
      if(!image?.trim())continue;
      try {
        const uri=merchantPhoto(new URL(image,pageUrl).href);
        if(uri)return {findSpecs:specs,findImage:uri};
      } catch { /* Try the next asset of this same Product node. */ }
    }
    return {findSpecs:specs};
  };
  const countries=new Set<string>();
  const readCountries=(value:unknown,depth=0):void=>{
    if(depth>8||!value)return;
    if(Array.isArray(value)){value.forEach(v=>readCountries(v,depth+1));return;}
    if(typeof value!=='object')return;
    const row=value as Record<string,unknown>;
    const raw=row.addressCountry;
    const code=countryCodeForEvidence(typeof raw==='string'?raw:raw&&typeof raw==='object'?String((raw as Record<string,unknown>).name??''):null);
    if(code)countries.add(code);
    for(const region of [row.eligibleRegion].flat()) {
      const eligible=countryCodeForEvidence(typeof region==='string'?region:region&&typeof region==='object'?String((region as Record<string,unknown>).name??''):null);
      if(eligible)countries.add(eligible);
    }
    for(const key of ['offers','shippingDetails','shippingDestination','eligibleRegion'])readCountries(row[key],depth+1);
  };
  readCountries(product);

  // A product scorecard can copy Product markup without being a shopping page.
  const hasAddToCart = /<(?:button|input)\b[^>]*(?:name|id|value|aria-label)=["'][^"']*add[-_ ]to[-_ ](?:cart|bag)[^"']*["']/i.test(html)
    || /<button\b[^>]*>\s*add to (?:cart|bag)\s*<\/button>/i.test(html);
  const title = html.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1] ?? '';
  const editorialScorePage = !hasAddToCart && /\bscore\s*[:–-]\s*\d+(?:\.\d+)?\s*\/\s*10\b/i.test(title);
  return {
    ...(includeReference && nodes.length <= 1 && (!nodes.length || product) ? {referencePageSingleProduct:true} : {}),
    ...(includeReference && product && text(product.name) ? {reference:{
      title:text(product.name)!,
      image:nodeImage(product.image),
      description:text(product.description) ?? null,
    }} : {}),
    ...findFacts(), ...productDetails(),
    hasProductJsonLd: Boolean(product),
    attributes,
    ...(countries.size?{countryAvailability:{availableCountries:[...countries]}}:{}),
    name: text(product?.name), model: text(product?.model), sku: text(product?.sku),
    mpn: text(product?.mpn), gtin: text(product?.gtin ?? product?.gtin14 ?? product?.gtin13 ?? product?.gtin12 ?? product?.gtin8),
    brand: text(typeof brand === 'object' && brand ? (brand as Record<string, unknown>).name : brand),
    hasAddToCart,
    ...(editorialScorePage ? { editorialScorePage: true } : {}),
  };
}

function nodeImage(value:unknown):string|null {
  const first = Array.isArray(value) ? value[0] : value;
  const url = first && typeof first === 'object' ? first.contentUrl ?? first.url : first;
  return typeof url === 'string' && url.length <= 4096 ? url : null;
}
