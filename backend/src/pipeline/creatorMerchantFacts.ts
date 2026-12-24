import { creatorIdentity } from './urlCanonicalization';
import { readMerchantPageEvidence } from './merchantPageEvidence';
import { inspectPriceEvidence } from './CommercePriceEvidence';
type Parsers = {
  extractTitle: (html: string) => string | null;
  extractImage: (html: string, url: string) => string | null;
  metaTag: (html: string, key: string) => string | null;
};
import { extractEmbeddedStatePrice } from '../merchant-pricing/extract/embeddedState';
import { extractMetaPrice } from '../merchant-pricing/extract/metaTags';

export function cleanTitle(raw: string, host: string) {
  let name = raw.replace(/&amp;/gi, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  if (host === 'amazon.in') name = name.replace(/\s*[:|–-]\s*Amazon\.in(?:\s*:.*)?$/i, '');
  if (host === 'flipkart.com') {
    name = name.split(/\s+-\s+Buy\s+/i)[0]!;
    name = name.replace(/^([\w-]{3,})\s+\1\s+/i, '$1 ');
    const end = name.match(/\s(Fountain Pen|Ball Pen|Wrist Watch|Analog Watch)(?=\s*(?:\([^)]*\))?$)/i);
    if (end && name.slice(0, end.index).toLowerCase().includes(end[1]!.toLowerCase()))
      name = name.slice(0, end.index) + name.slice(end.index! + end[0].length);
  }
  return name.slice(0, 180);
}

function plain(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}
function merchantFacts(html: string, url: URL, metaTag: Parsers['metaTag']) {
  const host = url.hostname.replace(/^www\./, '');
  const amazon = host === 'amazon.in' && url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i);
  const title = amazon
    ? html.match(/<span\b[^>]*\bid=["']productTitle["'][^>]*>([^<]{1,600})</i)?.[1]?.trim()
    : null;
  const byline = amazon
    ? html
        .match(/<a\b[^>]*\bid=["']bylineInfo["'][^>]*>([^<]{1,100})</i)?.[1]
        ?.trim()
        .replace(/^Visit the (.+) Store$/i, '$1')
        .replace(/^Brand:\s*/i, '')
    : null;
  const price = amazon
    ? (html.match(
        /<span\b[^>]*\bid=["']apex-pricetopay-accessibility-label["'][^>]*>\s*₹\s*([\d,]+(?:\.\d{1,2})?)/i,
      )?.[1] ??
      html.match(
        /class=["'][^"']*\bpriceToPay\b[^"']*["'][^>]*>\s*<span class=["']a-offscreen["']>\s*₹\s*([\d,.]+)/i,
      )?.[1])
    : null;
  const meta = extractMetaPrice(html);
  const productPath =
    host === 'luxury.tatacliq.com'
      ? /\/p-mp\d+/i.test(url.pathname)
      : host === 'luxe.ajio.com'
        ? /\/p\/\d+/.test(url.pathname)
        : host === 'casiostore.bhawar.com'
          ? url.pathname.includes('/products/')
          : host === 'flipkart.com'
            ? url.pathname.includes('/p/itm')
            : Boolean(amazon);
  const identity = creatorIdentity(url.href);
  const knownProduct = Boolean(identity.id);
  const ogName =
    (knownProduct || productPath) && metaTag(html, 'og:image') ? metaTag(html, 'og:title') : null;
  const direct =
    ogName &&
    !/^(?:ajio|myntra|nykaa|meesho|flipkart|tata cliq|shopify)(?: online)?$|temporarily unavailable|not found|too many requests/i.test(
      ogName.trim(),
    ) &&
    !/^(?:online shopping|access denied|tata cliq luxury|ajio luxe|login|page not found)$/i.test(
      ogName.trim(),
    )
      ? ogName
      : null;
  // Select one product record from recognized storefront state, never recommendations.
  for (const match of html.matchAll(
    /<script\b[^>]*\bid=["'](?:__NEXT_DATA__|ProductJson-[\w-]+)["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const root = JSON.parse(match[1]!);
      const page = root?.props?.pageProps;
      const storefront = match[0].includes('ProductJson-');
      if (storefront && identity.id && root?.handle === identity.id && Array.isArray(root.variants)) {
        const selected = url.searchParams.get('variant');
        const variant = selected
          ? root.variants.find((v: Node) => plain(v.id) === selected)
          : root.variants.length === 1
            ? root.variants[0]
            : null;
        if ((selected && !variant) || !plain(root.title)) continue;
        return {
          name: plain(root.title),
          brand: plain(root.vendor),
          sku: plain(variant?.sku),
          image: plain(variant?.featured_image?.src) || plain(root.featured_image) || plain(root.images?.[0]),
          // Shopify's integer minor units are not a display currency.
          amount: !selected ? meta : null,
        };
      }
      const item =
        page?.product ??
        (host === 'myntra.com'
          ? page?.pdpData
          : host === 'meesho.com'
            ? page?.productDetails?.product
            : host === 'nykaa.com'
              ? page?.productData
              : host.endsWith('.ajio.com') || host === 'ajio.com'
                ? page?.productDetails
                : host.endsWith('.tatacliq.com') || host === 'tatacliq.com'
                  ? page?.productDetails
                  : host === 'flipkart.com'
                    ? page?.productInfo
                    : null) ??
        (storefront ? root : null);
      if (!item || typeof item !== 'object') continue;
      const name = plain(item.name) || plain(item.title) || plain(item.productName);
      const sku =
        plain(item.sku) ||
        plain(item.productCode) ||
        plain(item.styleId) ||
        plain(item.productId) ||
        plain(item.id);
      if (
        !name ||
        !sku ||
        !(productPath || knownProduct) ||
        (!url.pathname
          .toLowerCase()
          .split(/[-_\/]/)
          .includes(sku.toLowerCase()) &&
          sku !== identity.id &&
          sku !== url.searchParams.get('sku'))
      )
        continue;
      const amount = extractEmbeddedStatePrice(
        JSON.stringify({ finalPrice: item.finalPrice, priceCurrency: item.currency }),
      );
      return {
        name,
        sku,
        brand: plain(item.brand?.name) || plain(item.brand),
        image:
          plain(item.image?.url) ||
          plain(item.image) ||
          plain(item.imageUrl) ||
          plain(item.media?.albums?.[0]?.images?.[0]?.imageURL),
        amount,
      };
    } catch {
      /* malformed state is not evidence */
    }
  }
  return {
    name: title || direct,
    sku: amazon ? amazon[1] : url.searchParams.get('pid') || metaTag(html, 'product:retailer_item_id'),
    brand: byline || metaTag(html, 'product:brand'),
    image: null,
    amount: price ? { price: price.replace(/,/g, ''), currency: 'INR' } : meta,
  };
}

type Node = Record<string, unknown>;
const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const rows = (value: unknown): Node[] =>
  [value].flat().filter((x): x is Node => !!x && typeof x === 'object');
const variantKeys = ['variant', 'sku', 'pid', 'color', 'size', 'style', 'variantId'];
function matches(node: Node, url: URL) {
  if (!node.url) return false;
  try {
    const candidate = new URL(text(node.url), url);
    return (
      candidate.origin === url.origin &&
      (candidate.pathname.replace(/\/$/, '') === url.pathname.replace(/\/$/, '') ||
        creatorIdentity(candidate.href).key === creatorIdentity(url.href).key) &&
      variantKeys.every(
        (key) => !url.searchParams.has(key) || candidate.searchParams.get(key) === url.searchParams.get(key),
      )
    );
  } catch {
    return false;
  }
}
function choose(nodes: Node[], url: URL) {
  const requested = ['sku', 'variant', 'variantId', 'pid']
    .map((k) => url.searchParams.get(k))
    .filter(Boolean);
  const exact = nodes.filter((n) => {
    if (
      requested.length &&
      (n.sku || n.productID) &&
      ![text(n.sku), text(n.productID)].some((id) => requested.includes(id))
    )
      return false;
    if (matches(n, url)) return true;
    if (!requested.length || ![text(n.sku), text(n.productID)].some((id) => requested.includes(id)))
      return false;
    if (n.url) {
      try {
        const target = new URL(text(n.url), url);
        if (
          target.origin !== url.origin ||
          variantKeys.some(
            (k) =>
              url.searchParams.has(k) &&
              target.searchParams.has(k) &&
              url.searchParams.get(k) !== target.searchParams.get(k),
          )
        )
          return false;
      } catch {
        return false;
      }
    }
    return true;
  });
  if (exact.length === 1) return exact[0];
  if (nodes.length === 1 && !nodes[0]?.url && !requested.length) return nodes[0];
  return undefined;
}

export function productEvidence(html: string, url: URL, { extractTitle, extractImage, metaTag }: Parsers) {
  const nodes: Node[] = [];
  function visit(value: unknown, depth = 0) {
    if (depth > 10) return;
    for (const row of rows(value)) {
      const types = [row['@type']].flat().map((t) => text(t).split('/').pop());
      if (types.includes('Product') || types.includes('IndividualProduct')) nodes.push(row);
      for (const key of ['@graph', 'mainEntity', 'hasVariant']) visit(row[key], depth + 1);
    }
  }
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      visit(JSON.parse(match[1]!));
    } catch {
      /* Try other schema blocks. */
    }
  }
  const selected = choose(nodes, url);
  const facts = merchantFacts(html, url, metaTag);
  const host = url.hostname.replace(/^www\./, '');
  const evidence = readMerchantPageEvidence(html, url.href, true);
  // A normal storefront may load a login widget. Reject visible challenge
  // pages without mistaking the widget's script URL for a challenge.
  const visible = html
    .slice(0, 20000)
    .replace(
      /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<[^>]*>/gi,
      ' ',
    );
  const blocked =
    /\bcaptcha\b|robot check|verify (?:that )?you (?:are|'re)|access denied|just a moment|security check required/i.test(
      visible,
    );
  const trustworthy =
    !blocked &&
    !evidence.editorialScorePage &&
    (nodes.length
      ? Boolean(selected)
      : facts.name ||
        evidence.hasAddToCart ||
        metaTag(html, 'og:type')?.toLowerCase().startsWith('product') ||
        Boolean(metaTag(html, 'product:price:amount') && metaTag(html, 'og:title')));
  const name = trustworthy
    ? cleanTitle(text(selected?.name) || facts.name || extractTitle(html) || '', host)
    : '';
  const offers = rows(selected?.offers);
  const offer = offers.length === 1 && !offers[0]?.url ? offers[0] : choose(offers, url);
  const fallback =
    !offers.length && nodes.length <= 1 && !variantKeys.some((k) => url.searchParams.has(k))
      ? facts.amount
      : null;
  const amount = offers.length ? text(offer?.price) : fallback?.price;
  const currency = offers.length ? text(offer?.priceCurrency) : fallback?.currency;
  const money = inspectPriceEvidence(amount, currency);
  const soldOut = /outofstock|soldout|discontinued/i.test(text(offer?.availability));
  const validUntil = text(offer?.priceValidUntil);
  const expired = Boolean(
    validUntil && Date.parse(validUntil) + (validUntil.length === 10 ? 86400000 : 0) < Date.now(),
  );
  const price =
    name &&
    currency &&
    /^[A-Z]{3}$/.test(currency) &&
    money.parsedAmount !== null &&
    money.parsedAmount > 0 &&
    !soldOut &&
    !expired
      ? currency + ' ' + money.parsedAmount
      : null;
  const img = [selected?.image].flat()[0];
  const raw =
    text(img) || text(rows(img)[0]?.contentUrl) || text(rows(img)[0]?.url) || (!nodes.length && facts.image);
  let image: string | null = null;
  if (name)
    try {
      image = raw
        ? new URL(raw, url).href
        : extractImage(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), url.href);
    } catch {
      /* Optional. */
    }
  return {
    name,
    image,
    price,
    currency: price ? currency : null,
    soldOut,
    merchant: url.hostname.replace(/^www\./, ''),
    brand: name
      ? text(selected?.brand) ||
        text(rows(selected?.brand)[0]?.name) ||
        facts.brand ||
        (host === 'amazon.in' && /^Apple Watch\b/i.test(name) ? 'Apple' : null)
      : null,
    sku: name ? text(selected?.sku) || facts.sku || null : null,
  };
}
