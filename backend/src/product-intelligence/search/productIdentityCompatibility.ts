import { validGtin } from '../../product-observation/continuity';
import {merchantCapability} from './merchantCapabilities';
import {compareAttributes, normalizeFlavour, type ProductAttribute, quantity} from '../../product-observation/contract';
import { normalizeProductIdentityTokens } from '../normalizer/ProductIdentityCanonicalizer';

export type ProductIdentityExpectation = {
  visualMerchantPolicy?: 2;
  visualLookupOnly?: boolean;
  observedColour?: import("../../product-observation/contract").ProductAttribute;
  offerAttributes?: ProductAttribute[];
  attributes?: ProductAttribute[];
  brand?: string | null;
  name?: string | null;
  model?: string | null;
  category?: string | null;
  variantContext?: string | null;
  gtin?: string | null;
  mpn?: string | null;
};

export type ProductIdentityCandidate = {
  sku?:string;
  findImage?:string;
  verifiedPagePhoto?:string;
  findSpecs?:Record<string,string>;
  attributes?: ProductAttribute[];
  title?: string | null;
  brand?: string | null;
  model?: string | null;
  merchantUrl?: string | null;
  category?: string | null;
  /** Product-scoped facts read from merchant HTML, never discovery snippets. */
  variantContext?: string | null;
  gtin?: string | null;
  mpn?: string | null;
};

export type ProductIdentityCompatibility = {
  ok: boolean;
  reason:
    | null
    | 'brand_unsupported'
    | 'brand_conflict'
    | 'model_missing'
    | 'model_conflict'
    | 'color_conflict'
    | 'type_conflict'
    | 'variant_missing'
    | 'variant_conflict'
    | 'identifier_mismatch';
};

/**
 * Words that describe a product but are not a brand. Used only to avoid
 * treating "satin" or "dress" as a competing brand. Not a brand directory.
 */
const GENERIC = new Set([
  'a', 'an', 'and', 'the', 'for', 'with', 'from', 'in', 'of', 'on', 'to', 'by',
  'new', 'buy', 'shop', 'official', 'best', 'sale', 'free', 'pack', 'set', 'pair',
  'pairs', 'size', 'sizes', 'small', 'medium', 'large', 'plus', 'petite', 'tall',
  'original', 'genuine', 'authentic', 'organic', 'unlocked', 'charging', 'warranty', 'wireless',
  'bluetooth', 'portable', 'replacement', 'compatible', 'certified', 'renewed',
  'refurbished', 'bundle', 'women', 'womens', 'woman', 'men', 'mens', 'man',
  'ladies', 'lady', 'unisex', 'kids', 'girl', 'girls', 'boy', 'boys', 'solid',
  'printed', 'print', 'striped', 'stripe', 'floral', 'casual', 'formal', 'party',
  'midi', 'mini', 'maxi', 'sheath', 'bodycon', 'sleeveless', 'slim', 'fitted',
  'flare', 'aline', 'cowl', 'neck', 'collar', 'sleeve', 'sleeves', 'short', 'long',
  'knee', 'ankle', 'length', 'running', 'carbon', 'frame', 'cotton', 'satin',
  'silk', 'leather', 'wool', 'denim', 'linen', 'polyester', 'chiffon', 'velvet',
  'nylon', 'suede', 'canvas', 'mesh', 'rubber', 'metal', 'steel', 'titanium',
  'ceramic', 'amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'walmart', 'ebay',
  'target', 'bestbuy', 'amzn', 'www', 'com', 'html', 'php', 'dp', 'gp', 'pd',
  'item', 'product', 'products', 'review', 'reviews', 'brand', 'site',
]);

const COLORS = new Set([
  'black', 'white', 'olive', 'green', 'blue', 'red', 'navy', 'beige', 'brown',
  'gray', 'grey', 'pink', 'purple', 'yellow', 'orange', 'gold', 'silver',
  'maroon', 'burgundy', 'cream', 'ivory', 'khaki', 'tan', 'teal', 'coral',
  'rust', 'charcoal', 'nude',
]);

/** Head-noun product types. Plurals collapse. Sheath vs midi stays "dress". */
const PRODUCT_TYPES: Record<string, string> = {
  dress: 'dress',
  dresses: 'dress',
  gown: 'dress',
  jean: 'jeans',
  jeans: 'jeans',
  jogger: 'joggers',
  joggers: 'joggers',
  sneaker: 'shoe',
  sneakers: 'shoe',
  shoe: 'shoe',
  shoes: 'shoe',
  boot: 'shoe',
  boots: 'shoe',
  sandal: 'shoe',
  sandals: 'shoe',
  headphone: 'headphones',
  headphones: 'headphones',
  earbud: 'earbuds',
  earbuds: 'earbuds',
  phone: 'phone',
  smartphone: 'phone',
  iphone: 'phone',
  laptop: 'laptop',
  laptops: 'laptop',
  notebook: 'laptop',
  notebooks: 'laptop',
  macbook: 'laptop',
  tablet: 'tablet',
  watch: 'watch',
  bag: 'bag',
  handbag: 'bag',
  jacket: 'jacket',
  coat: 'coat',
  sweater: 'sweater',
  hoodie: 'hoodie',
  camera: 'camera',
  speaker: 'speaker',
  perfume: 'perfume',
  lipstick: 'lipstick',
  bike: 'bike',
  bicycle: 'bike',
};

function tokensOf(value: string | null | undefined): string[] {
  return normalizeProductIdentityTokens(value).map((token) => token.toLowerCase());
}

/** Brand, color, material, and product-type words are not a product line. */
export function isIdentityFillerToken(token: string): boolean {
  const key = token.toLowerCase();
  return GENERIC.has(key) || COLORS.has(key) || Boolean(PRODUCT_TYPES[key]);
}

function isModelLike(token: string): boolean {
  return /\d/.test(token);
}

function brandTokensOf(brand: string | null | undefined): string[] {
  return tokensOf(brand).filter((token) => token.length >= 2 && !GENERIC.has(token) && !COLORS.has(token));
}

const COMPANY_SUFFIX = new Set([
  'labs', 'lab', 'inc', 'llc', 'co', 'company', 'corp', 'corporation', 'store', 'brand', 'official',
]);

/**
 * Site-section words. They are not brands. Used only on URL paths so a
 * newsroom or press page is not a competing brand, while a slug that
 * actually names NEUDIS still conflicts.
 */
const PATH_SECTION = new Set([
  'newsroom', 'news', 'press', 'releases', 'release', 'blog', 'blogs',
  'stories', 'story', 'media', 'about', 'pdp',
]);

function brandSupportedByText(text: string | null | undefined, brandTokens: string[]): boolean {
  if (!brandTokens.length) return false;
  if (textHasAll(text, brandTokens)) return true;
  const joined = brandTokens.join('');
  if (joined.length < 4) return false;
  return tokensOf(text).some((token) => {
    if (token.length < 4) return false;
    if (token === joined) return true;
    if (joined.startsWith(token) && COMPANY_SUFFIX.has(joined.slice(token.length))) return true;
    if (token.startsWith(joined) && COMPANY_SUFFIX.has(token.slice(joined.length))) return true;
    return false;
  });
}

function hostSupportsBrand(url: string | null | undefined, brandTokens: string[]): boolean {
  if (!url || !brandTokens.length) return false;
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  } catch {
    return false;
  }
  const slug = brandTokens.join('');
  return slug.length >= 2 && host.includes(slug);
}

function textHasAll(text: string | null | undefined, needed: string[]): boolean {
  if (!needed.length) return false;
  const tokens = new Set(tokensOf(text));
  return needed.every((token) => tokens.has(token));
}

/** Ignore only standalone navigation directories that describe a known product type.
 * Keep the terminal slug and any explicit brand in the path. */
export function productPathParts(url: string): string[] {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  return parts.filter((part, index) => {
    const key = decodeURIComponent(part).toLowerCase();
    return index === parts.length - 1 || !(PRODUCT_TYPES[key] || (key.endsWith('s') && PRODUCT_TYPES[key.slice(0, -1)]));
  });
}

/** Amazon-style `/{title-slug}/dp/{asin}` slug. The ASIN itself is not a brand. */
function slugTokens(url: string | null | undefined, brandCheck = false): string[] {
  if (!url) return [];
  try {
    const capability = merchantCapability(url);
    if (capability) {
      if (capability.slug < 0) return [];
      return tokensOf(new URL(url).pathname.split('/').filter(Boolean)[capability.slug] ?? '');
    }
    const parts = brandCheck ? productPathParts(url) : new URL(url).pathname.split('/').filter(Boolean);
    while (parts.length && /^(site|shop|buy|en|us|uk|in|gb|eu|global|www)$/i.test(parts[0] ?? '')) {
      parts.shift();
    }
    const stop = parts.findIndex((part) => /^(dp|gp|product|products|p|pd|item|buy|d)$/i.test(part));
    // Without a recognized product route, directory names are navigation.
    // The terminal slug still supplies a contradiction if it names a different brand.
    const brandParts = stop > 0 ? parts.slice(0, stop) : stop === 0 ? parts : parts.slice(-1);
    return brandParts
      .flatMap((part) => tokensOf(decodeURIComponent(part)))
      .filter((token) => !PATH_SECTION.has(token));
  } catch {
    return [];
  }
}

/**
 * First brand-like token that is not the requested brand and not part of the
 * requested name/model. Later slug words ("unlocked", "charging") are ignored
 * once an expected token has already led.
 */
function allowedTokenPrefix(token: string, allowed: Set<string>): boolean {
  if (token.length < 3) return false;
  for (const known of allowed) {
    if (known.length > token.length && known.startsWith(token)) return true;
  }
  return false;
}

function leadingForeignBrand(tokens: string[], allowed: Set<string>): string | null {
  for (const token of tokens) {
    if (token.length < 3 || GENERIC.has(token) || COLORS.has(token) || isModelLike(token)) continue;
    if (PRODUCT_TYPES[token]) continue;
    if (allowed.has(token) || allowedTokenPrefix(token, allowed)) return null;
    return token;
  }
  return null;
}

function colorsIn(value: string | null | undefined): Set<string> {
  const found = new Set<string>();
  for (const token of tokensOf(value)) {
    if (!COLORS.has(token)) continue;
    found.add(token === 'grey' ? 'gray' : token);
  }
  return found;
}

export function typesIn(value: string | null | undefined): Set<string> {
  const found = new Set<string>();
  for (const token of tokensOf(value)) {
    const type = PRODUCT_TYPES[token];
    if (type) found.add(type);
  }
  return found;
}

function setsConflict(left: Set<string>, right: Set<string>): boolean {
  if (!left.size || !right.size) return false;
  for (const token of left) if (right.has(token)) return false;
  return true;
}

function modelStem(token: string): string {
  return token.replace(/\d+/g, '#');
}

function meaningfulModelTokens(model: string, brand: string | null | undefined): string[] {
  const brandTokens = new Set(brandTokensOf(brand));
  return tokensOf(model).filter(
    (token) => token.length >= 2 && !GENERIC.has(token) && !COLORS.has(token) && !brandTokens.has(token),
  );
}

function impliedModelTokens(name: string | null | undefined): string[] {
  return tokensOf(name).filter((token) => /\d/.test(token) && /[a-z]/i.test(token));
}

function urlPathTokens(url: string | null | undefined): string[] {
  if (!url) return [];
  try {
    return tokensOf(decodeURIComponent(new URL(url).pathname));
  } catch {
    return [];
  }
}

/** Space/hyphen variants only: no edit distance, reordered letters, digits,
 * filler words, or joining across title/model/URL-segment boundaries. */
function alphabeticModelSpans(tokens: string[]) {
  const spans: { key: string; start: number; end: number }[] = [];
  for (let start = 0; start < tokens.length; start++) {
    let key = '';
    for (let end = start; end < Math.min(tokens.length, start + 3); end++) {
      const token = tokens[end]!;
      if (!/^[a-z]{2,}$/.test(token) || isIdentityFillerToken(token)) break;
      key += token;
      if (key.length > 40) break;
      if (key.length >= 4) spans.push({ key, start, end });
    }
  }
  return spans;
}

function explicitModelSupported(requested: string[], groups: string[][]): boolean {
  const literal = new Set(groups.flat());
  const covered = requested.map(token => literal.has(token));
  if (covered.every(Boolean)) return true;
  const candidateSpans = new Set(groups.flatMap(group => alphabeticModelSpans(group).map(s => s.key)));
  for (const span of alphabeticModelSpans(requested)) {
    if (!candidateSpans.has(span.key)) continue;
    for (let i = span.start; i <= span.end; i++) covered[i] = true;
  }
  return covered.every(Boolean);
}

function urlModelGroups(url: string | null | undefined): string[][] {
  if (!url) return [];
  try {
    return new URL(url).pathname.split('/').filter(Boolean).map(part => tokensOf(decodeURIComponent(part)));
  } catch {
    return [];
  }
}

/**
 * Hard identity gate. Quality scores are not an input.
 * A missing requested brand, model, color, or type is not a failure by itself;
 * a present request that the candidate contradicts is.
 */
export type ProductIdentityGateOptions = {
  /**
   * Discovery titles often omit the brand. Ranking rejects an explicit other
   * brand, then enrichment re-checks that title, extracted brand, or host
   * actually supports the requested brand.
   */
  requireBrandSupport?: boolean;
  /** Discovery may omit variants; final merchant admission must establish them. */
  requireVariantSupport?: boolean;
};

export function assessProductIdentityCompatibility(
  expected: ProductIdentityExpectation,
  candidate: ProductIdentityCandidate,
  options?: ProductIdentityGateOptions,
): ProductIdentityCompatibility {
  const pass = (): ProductIdentityCompatibility => ({ ok: true, reason: null });
  const fail = (reason: ProductIdentityCompatibility['reason']): ProductIdentityCompatibility => ({
    ok: false,
    reason,
  });

  const requestedBrand = brandTokensOf(expected.brand);
  const explicitModel = expected.model?.trim()
    ? meaningfulModelTokens(expected.model, expected.brand)
    : [];
  const allowed = new Set<string>([
    ...requestedBrand,
    ...(requestedBrand.length > 1 ? [requestedBrand.join('')] : []),
    ...tokensOf(expected.name),
    ...tokensOf(expected.model),
    ...alphabeticModelSpans(explicitModel).map(span => span.key),
  ]);
  const title = candidate.title ?? '';
  const foreign =
    leadingForeignBrand(tokensOf(title), allowed) ??
    leadingForeignBrand(slugTokens(candidate.merchantUrl, true), allowed);

  const requestedName = tokensOf(expected.name);
  // A page that names a brand is not a conflict until the request names a brand or product.
  if (foreign && (requestedBrand.length > 0 || requestedName.length > 0)) return fail('brand_conflict');
  if (requestedBrand.length) {
    const supported =
      brandSupportedByText(title, requestedBrand) ||
      brandSupportedByText(candidate.brand, requestedBrand) ||
      hostSupportsBrand(candidate.merchantUrl, requestedBrand);
    // Official manufacturers may label a requested product line as its brand
    // (Lenovo's live Product schema says ThinkPad). This exception needs both
    // the exact parent .com domain and a distinctive requested line token.
    let requestedLineBrand = false;
    try {
      const host = new URL(candidate.merchantUrl ?? '').hostname.replace(/^www\./i, '').toLowerCase();
      const parent = requestedBrand.join('') + '.com';
      const line = new Set(tokensOf([expected.name, expected.model].filter(Boolean).join(' ')));
      const subBrand = brandTokensOf(candidate.brand);
      requestedLineBrand = (host === parent || host.endsWith('.' + parent)) && subBrand.length > 0
        && subBrand.some(token => !isIdentityFillerToken(token)) && subBrand.every(token => line.has(token));
    } catch { /* Missing/invalid URLs do not establish a parent brand. */ }
    if (candidate.brand?.trim() && !brandSupportedByText(candidate.brand, requestedBrand) && !requestedLineBrand) {
      return fail('brand_conflict');
    }
    if (!supported && options?.requireBrandSupport !== false) return fail('brand_unsupported');
  }

  const impliedModel = explicitModel.length ? [] : impliedModelTokens(expected.name);
  const requestedModel = explicitModel.length ? explicitModel : impliedModel;
  if (requestedModel.length) {
    const candidateModelTokens = [
      ...tokensOf(title),
      ...tokensOf(candidate.model),
      ...urlPathTokens(candidate.merchantUrl),
    ];
    if (explicitModel.length && !explicitModelSupported(explicitModel, [
      tokensOf(title), tokensOf(candidate.model), ...urlModelGroups(candidate.merchantUrl),
    ])) {
      return fail('model_missing');
    }
    const requestedSet = new Set(requestedModel);
    for (const token of candidateModelTokens) {
      if (!isModelLike(token) || requestedSet.has(token) || allowed.has(token)) continue;
      for (const required of requestedModel) {
        if (!isModelLike(required)) continue;
        const stem = modelStem(required);
        if (stem === modelStem(token) && stem.includes('#') && /[a-z]/i.test(stem)) {
          return fail('model_conflict');
        }
      }
    }
  }

  const expectedColors = new Set<string>([
    ...colorsIn(expected.name),
    ...colorsIn(expected.model),
  ]);
  const candidateColors = colorsIn(title);
  if (setsConflict(expectedColors, candidateColors)) return fail('color_conflict');

  const expectedTypes = new Set<string>([
    ...typesIn(expected.name),
    ...typesIn(expected.model),
    ...typesIn(expected.category),
  ]);
  const candidateTypes = new Set<string>([
    ...typesIn(title),
    ...typesIn(candidate.category),
    ...typesIn(slugTokens(candidate.merchantUrl).join(' ')),
  ]);
  if (setsConflict(expectedTypes, candidateTypes)) return fail('type_conflict');

  for (const key of ['gtin', 'mpn'] as const) {
    if (key === 'gtin' && expected.visualMerchantPolicy === 2 && sameBarcode(expected.gtin, candidate.gtin)) continue;
    if (expected[key]?.trim() && (candidate[key] || options?.requireVariantSupport !== false) && expected[key]!.replace(/[^a-z0-9]/gi, '').toLowerCase() !== candidate[key]?.replace(/[^a-z0-9]/gi, '').toLowerCase()) return fail('identifier_mismatch');
  }
  const requestedText = [expected.name, expected.model, expected.variantContext].filter(Boolean).join(' ');
  if (/\b(laptop|notebook|macbook|thinkpad|omnibook|ideapad|zenbook|vivobook|chromebook)\b/i.test(requestedText + ' ' + (expected.category ?? ''))) {
    const requested = laptopConstraints(requestedText);
    const actual = laptopConstraints([candidate.title, candidate.model, candidate.variantContext, ...urlPathTokens(candidate.merchantUrl)].filter(Boolean).join(' '));
    for (const [kind, values] of requested) {
      const available = actual.get(kind);
      if (!available?.size) { if (options?.requireVariantSupport === false) continue; return fail('variant_missing'); }
      if ([...values].some(value => !available.has(value)) || [...available].some(value => !values.has(value))) return fail('variant_conflict');
    }
  }
  if (expected.attributes?.length && options?.requireVariantSupport !== false) {
    const comparison = compareAttributes(expected.attributes, merchantAttributeFacts(expected.attributes, candidate));
    if (comparison !== 'supported') return fail(comparison === 'conflict' ? 'variant_conflict' : 'variant_missing');
  }
  return pass();
}

const MERCHANT_STORAGE = /\b(\d+(?:\.\d+)?)\s*(GB|TB)\b/gi;
const MERCHANT_LENGTH = /\b(\d+(?:\.\d+)?)\s*(mm|cm|m|inches|inch|in)\b/gi;
const MERCHANT_MATERIAL = /\b(?:stainless[ -]steel|carbon[ -]steel|cast[ -]iron|aluminium|aluminum|copper|ceramic|glass|silicone|plastic|titanium|wood|bamboo|porcelain|steel)\b/gi;

function titleStorage(text: string): string[] {
  const capacities = [...text.matchAll(MERCHANT_STORAGE)];
  const explicit: string[] = [];
  const bare: string[] = [];
  for (const match of capacities) {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    const amount = `${match[1]} ${match[2]!.toUpperCase()}`;
    if (/^\s*[-:]?\s*(?:RAM|DDR\d?|memory card)\b/i.test(after)
      || /\b(?:expandable(?:\s+(?:up\s+)?to)?|supports?(?:\s+up\s+to)?)\s*[: -]*$/i.test(before)) continue;
    if (/^\s*[-:]?\s*(?:SSD|storage|eMMC|ROM|HDD)\b/i.test(after)
      || /\b(?:SSD|storage|eMMC|ROM|HDD)\s*[: -]*$/i.test(before)) {
      explicit.push(amount);
    } else if (!/\b(?:RAM|DDR\d?)\s*[: -]*$/i.test(before)
      || /\b\d+\s*(?:GB|TB)\s*(?:RAM|DDR\d?)\s*$/i.test(before)) {
      bare.push(amount);
    }
  }
  return explicit.length ? explicit : bare;
}

/** Treat a title with several possible values as ambiguous. */
function singleTitleValue(values: string[]): string[] {
  return new Set(values.map(value => value.toLowerCase())).size === 1 ? values.slice(0, 1) : [];
}

/** Read per-attribute facts from structured data first, then the product title. */
export function merchantAttributeFacts(expected: ProductAttribute[], candidate: ProductIdentityCandidate): ProductAttribute[] {
  const actual = candidate.attributes ?? [];
  const body = (candidate.title ?? '').normalize('NFKC');
  const phrase = (value: string) => ` ${value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return expected.flatMap(attribute => {
    const structured = actual.filter(a => a.attribute === attribute.attribute);
    if (structured.length) return structured;
    let values: string[];
    if (attribute.attribute === 'storage' && /^\d+(?:\.\d+)?\s*(?:GB|TB)$/i.test(attribute.value)) {
      values = singleTitleValue(titleStorage(body));
    } else if (attribute.attribute === 'concentration' && /^(?:\d*\.)?\d+\s*%$/.test(attribute.value)) {
      values = singleTitleValue([...body.matchAll(/(?<![\w.])((?:\d*\.)?\d+)\s*%(?!\s*(?:off|discount|natural|organic|pure|recycled|vegan)\b)/gi)]
        .map(match => `${match[1]}%`));
    } else if (attribute.attribute === 'material') {
      const primary = (body.split(/\s+with\s+/i, 1)[0] ?? '').match(MERCHANT_MATERIAL);
      const materials = (primary ?? body.match(MERCHANT_MATERIAL) ?? [])
        .map(value => value.toLowerCase().replace(/-/g, ' ').replace('aluminum', 'aluminium'));
      const knownMaterial = attribute.value.match(MERCHANT_MATERIAL)?.some(value => phrase(value) === phrase(attribute.value));
      values = knownMaterial ? singleTitleValue(materials) : [];
      if (!values.length && phrase(body).includes(phrase(attribute.value))) values = [attribute.value];
    } else if (quantity(attribute.value)) {
      values = body.match(/\b\d+(?:\.\d+)?\s*(?:kg|mg|ml|g|l)\b/gi) ?? [];
    } else if (attribute.attribute === 'size' && /^\d+(?:\.\d+)?\s*(?:mm|cm|m|inches|inch|in)$/i.test(attribute.value)) {
      values = singleTitleValue([...body.matchAll(MERCHANT_LENGTH)]
        .filter(match => !/\sin$/i.test(match[0]))
        .map(match => `${match[1]} ${match[2]!.toLowerCase()}`));
    } else if (attribute.attribute === 'size') {
      values = [...body.matchAll(/\bsize[:\s-]+([\d]+(?:\.\d+)?|[2-5]?X{1,3}[SL]|XS|S|M|L)\b/gi)].map(match => match[1]!);
    } else if (attribute.attribute === 'pack_count') {
      values = [...body.matchAll(/\b(?:pack of\s+(\d+)|(\d+)[\s-]*(?:pack|count|ct))\b/gi)].map(match => (match[1] ?? match[2])!);
    } else if (attribute.attribute === 'colour') {
      values = phrase(body).includes(phrase(attribute.value)) ? [attribute.value] : [...colorsIn(body)];
    } else if (attribute.attribute === 'flavour') {
      values = ` ${normalizeFlavour(body)} `.includes(` ${normalizeFlavour(attribute.value)} `) ? [attribute.value] : [];
    } else if (attribute.attribute === 'product_form') {
      values = phrase(body).includes(phrase(attribute.value)) ? [attribute.value]
        : body.match(/\b(?:tub|stick|bar|cone|sandwich|cup|pint)\b/gi) ?? [];
    } else {
      values = phrase(body).includes(phrase(attribute.value)) ? [attribute.value] : [];
    }
    return values.map(value => ({ ...attribute, value }));
  });
}

/** Explicit laptop constraints are hard evidence, not a relevance bonus. Never
 * infer a generation from a year/CPU, or a CPU from a general product-line name. */
function laptopConstraints(value: string): Map<string, Set<string>> {
  const text = value.toLowerCase().replace(/[®™]/g, ' ');
  const result = new Map<string, Set<string>>();
  const add = (kind: string, value: string) => { const set = result.get(kind) ?? new Set<string>(); set.add(value.replace(/[^a-z0-9]/g, '')); result.set(kind, set); };
  for (const match of text.matchAll(/\bgen(?:eration)?[ -]*(\d+)\b|\b(\d+)(?:st|nd|rd|th)?[ -]*gen(?:eration)?\b/g)) add('generation', match[1] ?? match[2]!);
  for (const match of text.matchAll(/\b20[12]\d\b/g)) add('year', match[0]);
  for (const match of text.matchAll(/\bsnapdragon[ -]+x[ -]+(?:elite|plus)\b|\b(?:intel[ -]+)?(?:core[ -]+)?i[3579][ -]*\d{4,5}[a-z]*\b|\b(?:intel[ -]+)?core[ -]+ultra[ -]+\d\b|\bryzen[ -]+[3579][ -]+\d{4}[a-z]*\b|\b(?:apple[ -]+)?m[1-9](?:[ -]+(?:pro|max|ultra))?\b/g)) add('processor', match[0].replace(/^(intel|apple)[ -]+/, '').replace(/^core[ -]+(?=i)/, ''));
  for (const match of text.matchAll(/\b(\d+)\s*(gb|tb)[ -]*(ram|memory|ssd|storage|hdd)\b/g)) add(/ram|memory/.test(match[3]!) ? 'memory' : 'storage', match[1]! + match[2]!);
  return result;
}

export function isProductIdentityCompatible(
  expected: ProductIdentityExpectation,
  candidate: ProductIdentityCandidate,
  options?: ProductIdentityGateOptions,
): boolean {
  return assessProductIdentityCompatibility(expected, candidate, options).ok;
}

/**
 * Do not stamp the requested brand onto a page that already names another brand
 * in its title or product-url slug. A missing brand may still use the hint.
 */
export function merchantBrandAfterHint(input: {
  extractedBrand?: string | null;
  title?: string | null;
  brandHint?: string | null;
  productName?: string | null;
  merchantUrl?: string | null;
}): string | null {
  const extracted = input.extractedBrand?.trim() || null;
  if (extracted) return extracted;
  const hint = input.brandHint?.trim() || null;
  if (!hint) return null;
  const hintTokens = brandTokensOf(hint);
  const allowed = new Set<string>([...hintTokens, ...tokensOf(input.productName)]);
  const foreign =
    leadingForeignBrand(tokensOf(input.title), allowed) ??
    leadingForeignBrand(slugTokens(input.merchantUrl, true), allowed);
  if (foreign) return null;
  return hint;
}

export function sameBarcode(a?:string|null,b?:string|null) {
  return !!a && !!b && validGtin(a) && validGtin(b) && a.padStart(14,'0') === b.padStart(14,'0');
}
