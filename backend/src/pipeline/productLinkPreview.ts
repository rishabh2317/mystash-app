import {creatorQuality,creatorFailure} from './creatorRecovery';
import { renderCreatorHtml } from './creatorRender';
import { sharedPreview, Cooling, Busy } from './merchantConcurrency';
import { creatorIdentity,creatorProductLinks } from './urlCanonicalization';
import { productEvidence } from './creatorMerchantFacts';
import { localEvent } from '../finops/meter';
import {productRequestTimeout} from '../product-intelligence/budget';
import { getPipelineConfig } from '../config/pipelineConfig';
import { activeChatParameters, recordOpenAiCompletion } from './openaiCompletion';
import { readMerchantPageEvidence, type MerchantPageEvidence } from './merchantPageEvidence';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getEnv } from '../env';
import { tavilyExtractCanonicalUrl } from '../services/tavily';
import {
  detectPageLocale,
  inspectPriceEvidence,
  sourceContainsRawPrice,
  type CurrencyEvidenceSource,
} from './CommercePriceEvidence';
import { ingestLog } from './ingestLog';
import { safeFetch } from './safeHttp';
import { createOpenAIClient } from './openaiClient';
import { openaiCompletionWithRateLimit } from './openaiRateLimit';
import { canonicalizeProductUrl, externalIdForProductUrl } from './urlCanonicalization';

export { canonicalizeProductUrl, externalIdForProductUrl } from './urlCanonicalization';

const FETCH_TIMEOUT_MS = 18_000;
const MAX_HTML_BYTES = 900_000;
const MAX_EXTENDED_HEAD_BYTES = 1_800_000;

// Some storefronts put a large inline stylesheet before the product metadata.
// Extend the normal preview only to finish that head, using the same response.
function merchantPreviewHtml(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  const prefix = decoder.decode(bytes.subarray(0, MAX_HTML_BYTES));
  if (bytes.length <= MAX_HTML_BYTES || !/<head(?:\s|>)/i.test(prefix)
      || /<\/head\s*>|<body(?:\s|>)/i.test(prefix)) return prefix;

  const extended = decoder.decode(bytes);
  const end = /<\/head\s*>/i.exec(extended);
  return end ? extended.slice(0, end.index + end[0].length) : extended;
}
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CURRENT_EXTRACTION_SOURCES = new Set([
  'scrape_currency_v2',
  'ai_currency_v2',
]);
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function metaTag(html: string, prop: string): string | null {
  const esc = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${esc}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${esc}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${esc}["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${esc}["']`, 'i'),
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m?.[1]) return decodeBasicEntities(m[1]);
  }
  return null;
}

function extractTitle(html: string): string | null {
  const og = metaTag(html, 'og:title') ?? metaTag(html, 'twitter:title');
  if (og) return og.trim();
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (m?.[1]) return decodeBasicEntities(m[1].replace(/\s+/g, ' ').trim());
  return null;
}

function absolutizeImageUrl(raw: string, pageUrl: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  try {
    const abs = new URL(t, pageUrl).href;
    return abs.startsWith('http') ? abs : null;
  } catch {
    return t.startsWith('http') ? t : null;
  }
}

function extractImage(html: string, pageUrl: string, evidence?: MerchantPageEvidence): string | null {
  const og =
    metaTag(html, 'og:image:secure_url') ??
    metaTag(html, 'og:image:url') ??
    metaTag(html, 'og:image') ??
    metaTag(html, 'twitter:image:src') ??
    metaTag(html, 'twitter:image');
  if (og) {
    const u = absolutizeImageUrl(og, pageUrl);
    if (u) return u;
  }
  const linkImg = html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i);
  if (linkImg?.[1]) {
    const u = absolutizeImageUrl(linkImg[1], pageUrl);
    if (u) return u;
  }
  const fromLd = tryJsonLdImage(html, pageUrl);
  if (fromLd) return fromLd;
  const selected = amazonSelectedImage(html,pageUrl);
  if (selected && evidence?.findSpecs !== undefined && !/[?#]/.test(selected)) evidence.findImage = selected;
  return selected;
}

function amazonSelectedImage(html:string,pageUrl:string) {
  // Some Amazon PDPs expose the selected variant only in the main image element.
  if (/(^|\.)amazon\.(?:in|com|co\.uk|de|fr|ca|com\.au)$/.test(new URL(pageUrl).hostname)) {
    for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
      if (!/\sid=["']landingImage["']/i.test(tag)) continue;
      for (const attr of ['data-old-hires', 'src']) {
        const raw = tag.match(new RegExp(`\\s${attr}=["']([^"']+)["']`, 'i'))?.[1];
        if (!raw) continue;
        const url = absolutizeImageUrl(decodeBasicEntities(raw), pageUrl);
        if (url && /^https:\/\/(?:m\.media-amazon\.com|images(?:-[a-z]+)?\.ssl-images-amazon\.com)\/images\/I\//i.test(url)) return url;
      }
    }
  }
  return null;
}

function extractPriceString(html: string): string | null {
  const pairedMeta = [
    ['product:price:amount', 'product:price:currency'],
    ['og:price:amount', 'og:price:currency'],
  ];
  for (const [amountKey, currencyKey] of pairedMeta) {
    const amount = metaTag(html, amountKey!);
    const currency = metaTag(html, currencyKey!);
    if (amount && /\d/.test(amount)) {
      return currency ? `${currency} ${amount}`.trim() : amount.trim();
    }
  }

  for (const key of ['og:price:standard_amount', 'twitter:data1']) {
    const value = metaTag(html, key);
    if (value && /\d/.test(value)) return value.trim();
  }

  const fromLd = tryJsonLdPrice(html);
  if (fromLd) return fromLd;

  const loose = html.slice(0, 120_000).match(/\$\s*([\d,]+\.?\d{0,2})/);
  if (loose?.[1]) return `$${loose[1].replace(/\s+/g, '')}`;

  const inr = html.slice(0, 120_000).match(/₹\s*[\d,]+\.?\d{0,2}/);
  if (inr) return inr[0].replace(/\s+/g, '');

  const eur = html.slice(0, 120_000).match(/€\s*[\d,]+\.?\d{0,2}/);
  if (eur) return eur[0].replace(/\s+/g, '');

  const gbp = html.slice(0, 120_000).match(/£\s*[\d,]+\.?\d{0,2}/);
  if (gbp) return gbp[0].replace(/\s+/g, '');

  return null;
}

function tryJsonLdImage(html: string, pageUrl: string): string | null {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const raw = m[1].trim();
      const data = JSON.parse(raw) as unknown;
      const flat = flattenLdNodes(data);
      for (const node of flat) {
        if (!node || typeof node !== 'object') continue;
        const o = node as Record<string, unknown>;
        const types = o['@type'];
        const isProduct =
          types === 'Product' ||
          (Array.isArray(types) && types.includes('Product')) ||
          (typeof types === 'string' && types.includes('Product'));
        if (!isProduct) continue;
        const img = o.image;
        if (typeof img === 'string') {
          const u = absolutizeImageUrl(img, pageUrl);
          if (u) return u;
        }
        if (Array.isArray(img) && img[0] && typeof img[0] === 'string') {
          const u = absolutizeImageUrl(img[0], pageUrl);
          if (u) return u;
        }
        if (img && typeof img === 'object' && 'url' in img && typeof (img as { url: unknown }).url === 'string') {
          const u = absolutizeImageUrl((img as { url: string }).url, pageUrl);
          if (u) return u;
        }
      }
    } catch {
      /* next */
    }
  }
  return null;
}

function tryJsonLdPrice(html: string): string | null {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const raw = m[1].trim();
      const data = JSON.parse(raw) as unknown;
      const flat = flattenLdNodes(data);
      for (const node of flat) {
        if (!node || typeof node !== 'object') continue;
        const o = node as Record<string, unknown>;
        const types = o['@type'];
        const isProduct =
          types === 'Product' ||
          (Array.isArray(types) && types.includes('Product')) ||
          (typeof types === 'string' && types.includes('Product'));
        if (!isProduct) continue;
        const offers = o.offers;
        const offer = Array.isArray(offers) ? offers[0] : offers;
        if (offer && typeof offer === 'object') {
          const off = offer as Record<string, unknown>;
          const price = off.price ?? off.lowPrice ?? off.highPrice;
          const cur = off.priceCurrency;
          if (typeof price === 'number' || typeof price === 'string') {
            const p = String(price);
            if (/\d/.test(p)) {
              return typeof cur === 'string' && cur ? `${cur} ${p}` : p;
            }
          }
        }
      }
    } catch {
      /* next script */
    }
  }
  return null;
}

function flattenLdNodes(data: unknown): unknown[] {
  if (data === null || data === undefined) return [];
  if (Array.isArray(data)) return data.flatMap(flattenLdNodes);
  if (typeof data !== 'object') return [];
  const o = data as Record<string, unknown>;
  const out: unknown[] = [data];
  if (Array.isArray(o['@graph'])) {
    for (const g of o['@graph']) out.push(...flattenLdNodes(g));
  }
  return out;
}

export type ProductLinkPreview = {
  stale?: boolean;
  externalId: string;
  name: string;
  price: string;
  currency?: string;
  priceSource?: 'scrape' | 'ai' | 'canonical_cache';
  image?: string;
  merchantUrl: string;
  /** Hostname or brand site label — derived from URL / page. */
  merchant?: string;
  brand?: string;
  description?: string;
  /** Structured specs when extractor can provide them (JSON object). */
  specifications?: Record<string, string>;
  /**
   * Where the page identity came from. `tavily_gpt` is a hypothesis and must
   * not, by itself, become a User product.
   */
  identitySource?: 'merchant_html' | 'tavily_gpt' | 'canonical_cache';
  pageEvidence?: MerchantPageEvidence;
  pageRead?: 'READ' | 'UNAVAILABLE' | 'NOT_ATTEMPTED';
};

export type ProductLinkPreviewContext = {
  creatorLink?: boolean;
  refresh?: boolean;
  ingestId: string;
  traceId: string;
  /**
   * When false, a canonical_products row that only has name/price/image is not
   * treated as complete evidence (manual / direct-URL path).
   */
  acceptPartialCache?: boolean;
  allowAiFallback?: boolean;
};

const livePreviewMemo = new Map<string, {at:number;value:ProductLinkPreview}>();

export function isRichProductPreview(preview: {
  brand?: string | null;
  description?: string | null;
  specifications?: Record<string, string> | null;
}): boolean {
  const description = preview.description?.trim() ?? '';
  const brand = preview.brand?.trim() ?? '';
  const specCount = preview.specifications ? Object.keys(preview.specifications).length : 0;
  return description.length >= 20 || brand.length >= 2 || specCount > 0;
}

export function shouldUseCanonicalCacheHit(
  cached: {
    brand?: string | null;
    description?: string | null;
    specifications?: Record<string, string> | null;
  },
  acceptPartialCache?: boolean,
): boolean {
  return acceptPartialCache !== false || isRichProductPreview(cached);
}

export function rememberLiveProductPreview(
  canonicalUrl: string,
  preview: ProductLinkPreview,
): void {
  if (isRichProductPreview(preview)) {
    if(livePreviewMemo.size>=256)livePreviewMemo.delete(livePreviewMemo.keys().next().value!);
    livePreviewMemo.set(canonicalUrl,{at:Date.now(),value:preview});
  }
}

export function getLiveProductPreview(canonicalUrl: string): ProductLinkPreview | undefined {
  const row=livePreviewMemo.get(canonicalUrl);if(!row)return undefined;
  if(Date.now()-row.at>24*3600000){livePreviewMemo.delete(canonicalUrl);return undefined;}return row.value;
}

export function clearLiveProductPreviewMemoForTests(): void {
  livePreviewMemo.clear();
}

function rememberAndReturn(canonicalUrl: string, preview: ProductLinkPreview): ProductLinkPreview {
  rememberLiveProductPreview(canonicalUrl, preview);
  return preview;
}

function isFreshCache(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t < CACHE_TTL_MS;
}

function isValidHttpImageUrl(s: string | undefined): boolean {
  if (!s || typeof s !== 'string') return false;
  const t = s.trim();
  if (!t.startsWith('http://') && !t.startsWith('https://')) return false;
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function scrapeSuccess(
  price: string,
  currency: string | undefined,
  image: string | undefined,
): boolean {
  if (!price || price === '—' || !/\d/.test(price)) return false;
  return !!currency && isValidHttpImageUrl(image);
}

type CanonicalRow = {
  canonical_url: string;
  name: string;
  price: string;
  currency: string | null;
  image: string | null;
  extraction_source: string | null;
  last_extracted_at: string;
  page_evidence: MerchantPageEvidence|null;
  page_description: string|null;
};

async function loadFreshCanonical(
  admin: SupabaseClient,
  canonicalUrl: string,
  ctx: ProductLinkPreviewContext,
  stale = false,
): Promise<ProductLinkPreview | null> {
  const { data, error } = await admin
    .from('canonical_products')
    .select('canonical_url, name, price, currency, image, extraction_source, last_extracted_at, page_evidence, page_description')
    .eq('canonical_url', canonicalUrl)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as CanonicalRow;
  if (!row.page_evidence?.name) return null;
  if (stale ? (row.extraction_source !== 'scrape_currency_v2' ||
      !(Date.now()-Date.parse(row.last_extracted_at) <= 30*CACHE_TTL_MS)) :
      !isFreshCache(row.last_extracted_at)) return null;
  if (!CURRENT_EXTRACTION_SOURCES.has(row.extraction_source ?? '')) return null;

  ingestLog('info', 'product_link_preview.cache_hit', {
    canonicalUrl: ctx.creatorLink ? merchantFromUrl(canonicalUrl) : canonicalUrl.slice(0, 120),
    source: 'canonical_products',
  });
  const priceEvidence = inspectPriceEvidence(row.price, row.currency);
  ingestLog('info', 'offer.extraction.raw', {
    ...ctx,
    extractionSource: 'canonical_cache',
    rawPriceText: row.price,
    parsedAmount: priceEvidence.parsedAmount,
    parsedCurrency: priceEvidence.parsedCurrency,
    detectedCurrencySource: priceEvidence.detectedCurrencySource,
    merchantDomain: merchantFromUrl(canonicalUrl),
    pageLocale: null,
    priceBackedBySource: null,
  });

  return {
    externalId: externalIdForProductUrl(canonicalUrl),
    name: row.name,
    price: row.price,
    currency: row.currency ?? undefined,
    priceSource: row.extraction_source === 'ai_currency_v2' ? 'ai' : 'canonical_cache',
    image: row.image ?? undefined,
    merchantUrl: canonicalUrl,
    merchant: merchantFromUrl(canonicalUrl),
    identitySource: row.extraction_source === 'ai_currency_v2' ? 'tavily_gpt' : 'merchant_html',
    pageRead: 'READ',
    pageEvidence: row.page_evidence,
    description: row.page_description??undefined,
    brand: row.page_evidence.brand,
  };
}

async function upsertCanonicalProduct(
  admin: SupabaseClient,
  params: {
    canonicalUrl: string;
    name: string;
    price: string;
    currency: string | null;
    image: string | null;
    extractionSource: 'scrape_currency_v2' | 'ai_currency_v2';
    pageEvidence?: MerchantPageEvidence;
    pageDescription?: string;
  },
): Promise<void> {
  const { error } = await admin.from('canonical_products').upsert(
    {
      canonical_url: params.canonicalUrl,
      name: params.name,
      price: params.price,
      currency: params.currency,
      image: params.image,
      last_extracted_at: new Date().toISOString(),
      extraction_source: params.extractionSource,
      page_evidence: params.pageEvidence??null,
      page_description: params.pageDescription??null,
    },
    { onConflict: 'canonical_url' },
  );

  if (error) {
    ingestLog('warn', 'product_link_preview.canonical_upsert_failed', {
      message: error.message,
      code: error.code,
    });
  }
}

async function manualScrapeProductPage(merchantUrl: string, referenceOnly = false, creatorLink = false): Promise<{
  name: string;
  price: string;
  currency?: string;
  image?: string;
  html: string;
  parsed: URL;
  fetchOk: boolean;
  pageEvidence?: MerchantPageEvidence;
  status?: number;
  parsedAmount?: number | null;
  detectedCurrencySource?: CurrencyEvidenceSource;
  pageLocale?: string | null;
}> {
  let parsed: URL;
  try {
    parsed = new URL(merchantUrl);
  } catch {
    throw new Error('Invalid product URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Product URL must be http(s)');
  }

  let res: Response;
  try {
    res = await safeFetch(merchantUrl, {
      creatorLink,
      timeoutMs: productRequestTimeout(FETCH_TIMEOUT_MS),
      maxBytes: MAX_EXTENDED_HEAD_BYTES,
      ...(referenceOnly ? {maxRedirects:0} : {}),
      headers: { 'User-Agent': UA },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Could not fetch product page: ${msg}`);
  }

  if (!res.ok) {
    const host = parsed.hostname.replace(/^www\./, '');
    return {
      fetchOk: false,
      status: res.status,
      html: '',
      name: host,
      price: '—',
      parsed,
    };
  }

  const buf = await res.arrayBuffer();
  // Some shops append structured offers after the body. Creator HTTP already
  // enforces the decompressed byte ceiling, so inspect the whole bounded response.
  const html = creatorLink ? new TextDecoder().decode(buf) : merchantPreviewHtml(buf);

  if (creatorLink) {
    const target = new URL(res.url || merchantUrl);
    let card = productEvidence(html,target,{extractTitle,extractImage,metaTag});
    if (!card.name) {
      const dom=await renderCreatorHtml(html,target);
      if(dom) card=productEvidence(dom,target,{extractTitle,extractImage,metaTag});
    }
    if (!card.name) return {fetchOk:false,status:422,html:'',name:parsed.hostname.replace(/^www\./,''),price:'—',parsed};
    const evidence = readMerchantPageEvidence(html,target.href);
    const price = card.price ?? '—';
    const amount = inspectPriceEvidence(price,card.currency);
    return {fetchOk:true, html, name:card.name, price, currency:card.currency ?? undefined,
      image:card.image?.startsWith('https://') ? card.image : undefined, parsed:target,
      parsedAmount:amount.parsedAmount, detectedCurrencySource:amount.detectedCurrencySource,
      pageEvidence:{...evidence,soldOut:card.soldOut,name:card.name,brand:card.brand ?? evidence.brand,sku:card.sku ?? evidence.sku}};
  }

  let price = extractPriceString(html);
  if (price && !/\d/.test(price)) price = null;
  if (!price) price = '—';
  const priceEvidence = inspectPriceEvidence(price === '—' ? null : price);

  const pageEvidence = readMerchantPageEvidence(html, merchantUrl, referenceOnly);
  let name = pageEvidence.name ?? extractTitle(html);
  if (!name || name.length < 2) {
    name = parsed.hostname.replace(/^www\./, '');
  }
  if (name.length > 200) name = `${name.slice(0, 197)}…`;

  const image = extractImage(html, merchantUrl, pageEvidence) ?? undefined;

  return {
    fetchOk: true,
    pageEvidence,
    html,
    name,
    price,
    currency: priceEvidence.parsedCurrency ?? undefined,
    image,
    parsed,
    parsedAmount: priceEvidence.parsedAmount,
    detectedCurrencySource: priceEvidence.detectedCurrencySource,
    pageLocale: detectPageLocale(html),
  };
}

const TAVILY_GPT_MAX_MARKDOWN_CHARS = 48_000;
const TAVILY_GPT_MAX_IMAGES = 40;

type AiExtract = {
  name?: string;
  price?: string;
  imageUrl?: string;
  currency?: string;
  brand?: string;
  description?: string;
  specifications?: Record<string, string>;
};

function parseAiJson(raw: string): AiExtract | null {
  const trimmed = raw.trim();
  let body = trimmed;
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  if (fence?.[1]) body = fence[1].trim();
  try {
    return JSON.parse(body) as AiExtract;
  } catch {
    return null;
  }
}

async function extractCommerceFromTavilyWithGpt(
  admin: SupabaseClient,
  ctx: ProductLinkPreviewContext,
  tavilyMarkdown: string,
  tavilyImageUrls: string[],
  productNameHint: string,
): Promise<AiExtract | null> {
  if (!getEnv('OPENAI_API_KEY')) return null;

  const tavilyContent =
    tavilyMarkdown.length > TAVILY_GPT_MAX_MARKDOWN_CHARS
      ? `${tavilyMarkdown.slice(0, TAVILY_GPT_MAX_MARKDOWN_CHARS)}\n…`
      : tavilyMarkdown;
  const imageList = tavilyImageUrls.slice(0, TAVILY_GPT_MAX_IMAGES);
  const tavilyImagesBlock = imageList.length > 0 ? imageList.join('\n') : '(none)';

  const client = createOpenAIClient();
  const model = getPipelineConfig().openaiMerchantModel;
  const started = performance.now();
  const userPrompt =
    'You are an expert commerce data entry agent. I have extracted the following raw content from a product page:\n' +
    tavilyContent +
    '\n\nI also have these discovered image URLs:\n' +
    tavilyImagesBlock +
    '\n\nYour Task:\n' +
    'Identify the current sale price and its native currency from the page content.\n' +
    'Copy the price text verbatim, including its symbol or currency code. Do not convert currencies or infer currency from user locale, country, or domain.\n' +
    "Select the absolute best high-resolution 'hero' image URL from the list that represents the product.\n" +
    'Return only valid JSON: { "name": string, "price": string|null, "imageUrl": string, "currency": string|null, "brand": string|null, "description": string|null, "specifications": object|null }.\n' +
    'If currency is not explicit in the page content, return null for both price and currency.\n' +
    'specifications should be a flat string map of product attributes when present (e.g. Color, Storage, RAM) — omit or null if unknown.\n\n' +
    'Product name hint (from prior scrape or URL): ' +
    productNameHint;

  try {
    const completion = await openaiCompletionWithRateLimit(admin, {...ctx, stage:"merchant", model}, () =>
      client.chat.completions.create({
        model,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You output only compact JSON objects. Preserve explicit merchant currency exactly and never guess, convert, or localize a price.',
          },
          { role: 'user', content: userPrompt },
        ],
        ...activeChatParameters(model, 600, 0.1),
      }),
    );

    recordOpenAiCompletion(ctx, 'merchant', model, completion, Math.round(performance.now() - started));
    const raw = completion.choices[0]?.message?.content?.trim();
    if (!raw) return null;
    return parseAiJson(raw);
  } catch (e) {
    ingestLog('warn', 'product_link_preview.tavily_gpt_exception', {
      ...ctx,
      message: (e as Error).message?.slice(0, 160),
    });
    return null;
  }
}

function merchantFromUrl(canonicalUrl: string): string {
  try {
    return new URL(canonicalUrl).hostname.replace(/^www\./i, '');
  } catch {
    return 'merchant';
  }
}

function metaDescription(html: string): string | undefined {
  const d =
    metaTag(html, 'og:description') ??
    metaTag(html, 'twitter:description') ??
    metaTag(html, 'description');
  const t = d?.replace(/\s+/g, ' ').trim();
  return t && t.length >= 8 ? t.slice(0, 500) : undefined;
}

function toPreview(
  canonicalUrl: string,
  name: string,
  price: string,
  currency: string | undefined,
  image: string | undefined,
  extras?: {
    brand?: string;
    description?: string;
    merchant?: string;
    specifications?: Record<string, string>;
    priceSource?: ProductLinkPreview['priceSource'];
    identitySource?: ProductLinkPreview['identitySource'];
    pageEvidence?: MerchantPageEvidence;
    pageRead?: ProductLinkPreview['pageRead'];
  },
): ProductLinkPreview {
  return {
    externalId: externalIdForProductUrl(canonicalUrl),
    name,
    price,
    currency,
    priceSource: extras?.priceSource,
    image,
    merchantUrl: canonicalUrl,
    merchant: extras?.merchant ?? merchantFromUrl(canonicalUrl),
    brand: extras?.brand,
    description: extras?.description,
    specifications: extras?.specifications,
    identitySource: extras?.identitySource,
    pageEvidence: extras?.pageEvidence,
    pageRead: extras?.pageRead,
  };
}

async function runTavilyCommerceFallback(
  admin: SupabaseClient,
  ctx: ProductLinkPreviewContext,
  canonicalUrl: string,
  productNameHint: string,
): Promise<ProductLinkPreview | null> {
  if (!getEnv('TAVILY_API_KEY')) {
    return null;
  }

  const page = await tavilyExtractCanonicalUrl(canonicalUrl);
  if (!page || (!page.rawContent.trim() && page.images.length === 0)) {
    ingestLog('warn', 'product_link_preview.tavily_empty', { ...ctx });
    return null;
  }

  const ai = await extractCommerceFromTavilyWithGpt(
    admin,
    ctx,
    page.rawContent,
    page.images,
    productNameHint,
  );

  const rawPriceText =
    typeof ai?.price === 'string' && ai.price !== '—' && /\d/.test(ai.price)
      ? ai.price.trim()
      : null;
  const priceEvidence = inspectPriceEvidence(rawPriceText, ai?.currency);
  const priceBackedBySource = sourceContainsRawPrice(page.rawContent, rawPriceText);
  ingestLog(priceBackedBySource || !rawPriceText ? 'info' : 'warn', 'offer.extraction.raw', {
    ...ctx,
    extractionSource: 'tavily_gpt',
    rawPriceText,
    parsedAmount: priceEvidence.parsedAmount,
    parsedCurrency: priceEvidence.parsedCurrency,
    detectedCurrencySource: priceEvidence.detectedCurrencySource,
    merchantDomain: merchantFromUrl(canonicalUrl),
    pageLocale: detectPageLocale(page.rawContent),
    priceBackedBySource,
  });
  const aiPrice =
    rawPriceText && priceEvidence.parsedAmount !== null && priceBackedBySource
      ? rawPriceText
      : null;
  const aiImage =
    typeof ai?.imageUrl === 'string' && isValidHttpImageUrl(ai.imageUrl) ? ai.imageUrl.trim() : null;
  const aiName =
    typeof ai?.name === 'string' && ai.name.trim().length >= 2 ? ai.name.trim() : productNameHint;
  const aiCurrency = priceEvidence.parsedCurrency;

  // Missing price/image must not erase independently recovered Product facts.
  // GPT guesses alone remain insufficient, and another URL's evidence is rejected.
  const recoveredEvidence = readMerchantPageEvidence(page.rawContent, canonicalUrl);
  let samePage = false;
  try { samePage = canonicalizeProductUrl(page.url) === canonicalUrl; } catch { /* No URL identity. */ }
  const independentProduct = samePage && recoveredEvidence.hasProductJsonLd && Boolean(recoveredEvidence.name);
  if ((!aiPrice || !aiImage) && !independentProduct) return null;

  ingestLog('info', 'product_link_preview.tavily_fallback_ok', { ...ctx });
  if (aiPrice && aiImage) await upsertCanonicalProduct(admin, {
    canonicalUrl,
    name: aiName,
    price: aiPrice,
    currency: aiCurrency,
    image: aiImage,
    extractionSource: 'ai_currency_v2',
  });
  const aiBrand =
    typeof ai?.brand === 'string' && ai.brand.trim().length >= 2 ? ai.brand.trim() : undefined;
  const aiDesc =
    typeof ai?.description === 'string' && ai.description.trim().length >= 8
      ? ai.description.trim().slice(0, 500)
      : undefined;
  const aiSpecs =
    ai?.specifications && typeof ai.specifications === 'object' && !Array.isArray(ai.specifications)
      ? Object.fromEntries(
          Object.entries(ai.specifications)
            .filter(([, v]) => typeof v === 'string' && v.trim())
            .map(([k, v]) => [String(k).slice(0, 64), String(v).trim().slice(0, 120)]),
        )
      : undefined;
  return toPreview(canonicalUrl, independentProduct ? recoveredEvidence.name! : aiName, aiPrice ?? '—', aiCurrency ?? undefined, aiImage ?? undefined, {
    brand: independentProduct ? recoveredEvidence.brand : aiBrand,
    pageEvidence: independentProduct ? recoveredEvidence : undefined,
    description: aiDesc,
    specifications: aiSpecs,
    priceSource: aiPrice ? 'ai' : undefined,
    identitySource: 'tavily_gpt',
    pageRead: independentProduct ? 'READ' : 'UNAVAILABLE',
  });
}

/**
 * High-reliability product link preview: canonical cache → manual HTML scrape → Tavily Extract (advanced) + configured OpenAI model → graceful placeholders.
 */
export async function previewProductLink(
  admin: SupabaseClient,
  productUrl: string,
  ctx: ProductLinkPreviewContext,
): Promise<ProductLinkPreview> {
  const canonicalUrl = ctx.creatorLink
    ? [...creatorProductLinks([productUrl]).keys()][0]
    : canonicalizeProductUrl(productUrl);
  if (!canonicalUrl) throw Error('Invalid product URL');
  if (!ctx.creatorLink) return runPreview(admin, canonicalUrl, ctx);
  const key = [!!ctx.allowAiFallback, !!ctx.refresh, !!ctx.acceptPartialCache, canonicalUrl].join(':');
  const started = Date.now();
  const pending = pendingCreatorPreviews.get(key);
  if (pending) return observePreview(pending, started);
  if (pendingCreatorPreviews.size >= 64) throw new Busy();
  const request = sharedPreview(key, () => creatorPreview(admin, canonicalUrl, ctx)).finally(() =>
    pendingCreatorPreviews.delete(key),
  );
  pendingCreatorPreviews.set(key, request);
  return observePreview(request, started);
}
async function observePreview(request: Promise<ProductLinkPreview>, started: number) {
  try {
    const product = await request;
    await localEvent('creator_preview', {
      ms: Date.now() - started,
      quality: creatorQuality(product),
      success: 1,
      ...(product.stale ? { stale: 1 } : {}),
    });
    return product;
  } catch (error) {
    await localEvent('creator_preview', {
      ms: Date.now() - started,
      quality: 0,
      success: 0,
      [creatorFailure(String(error))]: 1,
    });
    throw error;
  }
}
const pendingCreatorPreviews = new Map<string,Promise<ProductLinkPreview>>();
async function runPreview(admin:SupabaseClient,canonicalUrl:string,ctx:ProductLinkPreviewContext):Promise<ProductLinkPreview> {

  let parsed: URL;
  try {
    parsed = new URL(canonicalUrl);
  } catch {
    throw new Error('Invalid product URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Product URL must be http(s)');
  }

  const memo = getLiveProductPreview(canonicalUrl);
  if (!ctx.refresh && memo && isRichProductPreview(memo) && (!ctx.creatorLink || memo.pageRead==='READ')) {
    await localEvent('merchant_memory_cache',{hit:1});
    return memo;
  }

  const cached = await loadFreshCanonical(admin, canonicalUrl, ctx);
  if (!ctx.refresh && cached) {
    if (shouldUseCanonicalCacheHit(cached, ctx.acceptPartialCache)) {
      await localEvent('merchant_cache',{hit:1});
      return cached;
    }
    ingestLog('info', 'product_link_preview.cache_partial_skipped', {
      canonicalUrl: canonicalUrl.slice(0, 120),
    });
  }

  let scrape: Awaited<ReturnType<typeof manualScrapeProductPage>>;
  try {
    scrape = await manualScrapeProductPage(canonicalUrl,false,ctx.creatorLink);
  } catch (e) {
    let hostShort = 'product';
    try {
      hostShort = new URL(canonicalUrl).hostname.replace(/^www\./, '');
    } catch {
      /* */
    }
    ingestLog('warn', 'product_link_preview.scrape_failed', {
      ...ctx,
      message: (e as Error).message?.slice(0, 160),
    });
    if (ctx.creatorLink) throw e;
    const tavilyAfterThrow = ctx.allowAiFallback===false ? null : await runTavilyCommerceFallback(admin, ctx, canonicalUrl, hostShort);
    if (tavilyAfterThrow) return rememberAndReturn(canonicalUrl, tavilyAfterThrow);
    return rememberAndReturn(
      canonicalUrl,
      toPreview(canonicalUrl, hostShort, '—', undefined, undefined),
    );
  }

  ingestLog('info', 'offer.extraction.raw', {
    ...ctx,
    extractionSource: 'merchant_html',
    httpStatus: scrape.status ?? 200,
    hasProductSchema: scrape.pageEvidence?.hasProductJsonLd ?? false,
    hasBuyingControl: scrape.pageEvidence?.hasAddToCart ?? false,
    rawPriceText: scrape.price === '—' ? null : scrape.price,
    parsedAmount: scrape.parsedAmount ?? null,
    parsedCurrency: scrape.currency ?? null,
    detectedCurrencySource: scrape.detectedCurrencySource ?? 'none',
    merchantDomain: scrape.parsed.hostname.replace(/^www\./i, ''),
    pageLocale: scrape.pageLocale ?? null,
    priceBackedBySource: scrape.price !== '—',
  });

  if (scrape.fetchOk && (scrape.pageEvidence?.name || scrapeSuccess(scrape.price, scrape.currency, scrape.image))) {
    const resolvedUrl = ctx.creatorLink ? [...creatorProductLinks([scrape.parsed.href]).keys()][0] ?? canonicalUrl : canonicalUrl;
    await upsertCanonicalProduct(admin, {
      canonicalUrl: resolvedUrl,
      name: scrape.name,
      price: scrape.price,
      currency: scrape.currency ?? null,
      image: scrape.image ?? null,
      extractionSource: 'scrape_currency_v2',
      pageEvidence: scrape.pageEvidence,
      pageDescription: metaDescription(scrape.html)??undefined,
    });
    if (ctx.creatorLink) await rememberAlias(admin,canonicalUrl,resolvedUrl);
    return rememberAndReturn(
      canonicalUrl,
      toPreview(resolvedUrl, scrape.name, scrape.price, scrape.currency, scrape.image, {
        brand: scrape.pageEvidence?.brand,
        description: metaDescription(scrape.html),
        priceSource: 'scrape',
        identitySource: 'merchant_html',
        pageRead: scrape.fetchOk ? 'READ' : 'UNAVAILABLE',
        pageEvidence: scrape.pageEvidence,
      }),
    );
  }

  if (ctx.creatorLink && scrape.status && scrape.status !== 422)
    throw new Error('Merchant did not provide a product page (HTTP ' + scrape.status + ').');
  const tavilyOut = ctx.allowAiFallback===false ? null : await runTavilyCommerceFallback(admin, ctx, canonicalUrl, scrape.name);
  if (tavilyOut) {
    return rememberAndReturn(canonicalUrl, tavilyOut);
  }

  ingestLog('info', 'product_link_preview.graceful_degraded', {
    ...ctx,
    fetchOk: scrape.fetchOk,
    triedTavily: !!getEnv('TAVILY_API_KEY'),
  });

  return rememberAndReturn(
    canonicalUrl,
    toPreview(
      canonicalUrl,
      scrape.name,
      scrape.price === '—' ? '—' : scrape.price,
      scrape.currency,
      scrape.image,
      {
        brand: scrape.pageEvidence?.brand,
        description: metaDescription(scrape.html),
        priceSource: scrape.price === '—' ? undefined : 'scrape',
        identitySource: 'merchant_html',
        pageRead: scrape.fetchOk ? 'READ' : 'UNAVAILABLE',
        pageEvidence: scrape.pageEvidence,
      },
    ),
  );
}

// Reference reads share merchant HTTP safeguards, byte limits, FinOps and deadlines.
export async function readProductReferencePage(url:string) {
  const page = await manualScrapeProductPage(url, true);
  const facts = page.pageEvidence;
  if (!page.fetchOk || !facts) return undefined;
  if (facts.referencePageSingleProduct) {
    const title = facts.reference?.title ?? extractTitle(page.html);
    if (title) facts.reference = {
      title,
      image:facts.reference?.image ?? metaTag(page.html,'og:image'),
      description:facts.reference?.description ?? metaTag(page.html,'og:description'),
    };
  }
  return facts;
}

async function rememberAlias(admin: SupabaseClient, input: string, resolved: string) {
  const a = creatorIdentity(input),
    b = creatorIdentity(resolved);
  if (input === resolved && !a.id) return;
  // Never allow a redirect to rewrite the identity of another known SKU.
  if (a.id && (a.host !== b.host || a.id !== b.id || a.key !== b.key)) return;
  const aliases = [...new Set([a.key, b.key])].map((identity) => ({
    identity,
    canonical_url: resolved,
    seen_at: new Date().toISOString(),
  }));
  await admin
    .from('creator_product_aliases')
    .upsert(aliases, { onConflict: 'identity' })
    .then(
      () => {},
      () => {},
    );
}
async function creatorPreview(admin: SupabaseClient, input: string, ctx: ProductLinkPreviewContext) {
  const identity = creatorIdentity(input);
  let target = input;
  if (!ctx.refresh && !isRichProductPreview(getLiveProductPreview(input) ?? {})) {
    const { data } = await admin
      .from('creator_product_aliases')
      .select('canonical_url,seen_at')
      .eq('identity', identity.key)
      .maybeSingle();
    if (
      data?.canonical_url &&
      Date.now() - Date.parse(data.seen_at) < (identity.id ? 30 * CACHE_TTL_MS : CACHE_TTL_MS)
    ) {
      target = data.canonical_url;
    }
  }
  try {
    const result = await runPreview(admin, target, ctx);
    if (result.pageRead === 'UNAVAILABLE') throw Error('No product evidence');
    return { ...result, externalId: externalIdForProductUrl(input) };
  } catch (error) {
    const code =
      error instanceof Cooling ? error.status : Number((error as Error).message.match(/HTTP (\d+)/)?.[1]);
    if (!ctx.refresh && ![401, 404, 410].includes(code)) {
      const cached = await loadFreshCanonical(admin, target, ctx, true);
      if (cached)
        return {
          ...cached,
          externalId: externalIdForProductUrl(input),
          stale: true,
          price: '—',
          currency: undefined,
          priceSource: undefined,
          pageEvidence: undefined,
        };
    }
    if (error instanceof Cooling) throw Error('Merchant cooldown HTTP ' + error.status);
    throw error;
  }
}
