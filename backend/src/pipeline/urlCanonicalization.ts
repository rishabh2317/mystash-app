/**
 * Pure URL canonicalization and identity shared by ingest product previews, user imports,
 * and content sources.
 *
 * Extracted from `productLinkPreview.ts` (which re-exports it) so callers that only
 * need URL identity do not pull in the Tavily / OpenAI module graph.
 */

import { createHash } from 'node:crypto';

const TRACKING_QUERY_KEYS = new Set(
  [
    'gclid',
    'fbclid',
    'msclkid',
    'dclid',
    'ref',
    'referrer',
    'source',
    's_kwcid',
    'mc_cid',
    'mc_eid',
    'igshid',
    'mkt_tok',
    'mkwid',
    'affiliate',
    'partner',
    'tag',
    'cmpid',
    'ad_id',
    'campaign_id',
    'otracker',
    'trkid',
    'afftrack',
    'si',
    '_ga',
    '_gl',
    'gbraid',
    'wbraid',
    'yclid',
    'ymclid',
    'eud',
    'spm',
    'ved',
    'usg',
    'ocid',
    'cvid',
    'sca_esv',
    'srsltid',
  ].map((k) => k.toLowerCase()),
);

/**
 * Strips hash, UTM (`utm_*`), and common tracking query params so the same product URL dedupes in cache.
 */
export function canonicalizeProductUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    const keys = [...u.searchParams.keys()];
    for (const k of keys) {
      const kl = k.toLowerCase();
      if (kl.startsWith('utm_') || TRACKING_QUERY_KEYS.has(kl)) {
        u.searchParams.delete(k);
      }
    }
    return u.href;
  } catch {
    return raw.trim();
  }
}

/** Stable identity for a product / web page URL, keyed on its canonical form. */
export function externalIdForProductUrl(raw: string): string {
  const canonical = canonicalizeProductUrl(raw);
  const h = createHash('sha256').update(canonical).digest('hex').slice(0, 28);
  return `m_${h}`;
}

// Only the private destination keeps tracking, fragment, encoding and ordering.
// Never treat a creator-provided link as a catalog affiliate URL.
export function creatorProductLinks(inputs: readonly string[]) {
  const links = new Map<string,string>();
  for (const input of inputs) {
    const raw = typeof input === 'string' ? input.trim() : '';
    if (!raw || raw.length > 4096 || /[\s\\\u0000-\u001f]/.test(raw)) continue;
    try {
      const url = new URL(canonicalizeProductUrl(raw));
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) continue;
      for (const key of [...url.searchParams.keys()]) {
        if (/^(affid|affextparam\d*|aff_id|affiliate_id|ascsubtag|linkcode|linkid|subid\d*|ref_|referrer_id|clickid|irclickid|attributionid|signature|sig|token|expires|x-amz-.*)$/i.test(key))
          url.searchParams.delete(key);
      }
      if (/^(www\.)?amazon\.(in|com|co\.uk|de|fr|ca|com\.au)$/.test(url.hostname)) {
        const asin = url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/);
        if (asin) url.pathname = '/dp/' + asin[1];
      }
      url.searchParams.sort();
      if (!links.has(url.href)) links.set(url.href,raw);
    } catch { /* Caller validates the accepted link count. */ }
  }
  return links;
}

// Query dimensions not known to be tracking remain part of the variant identity.
export function creatorIdentity(input: string) {
  const u = new URL(input);
  const host = u.hostname.replace(/^www\./,'');
  const path = u.pathname;
  const match =
    host === 'flipkart.com' ? u.searchParams.get('pid') || path.match(/\/p\/(itm[\da-z]+)\/?$/i)?.[1] :
    /^(?:luxe\.)?ajio\.com$/.test(host) ? path.match(/\/p\/([\w-]+)\/?$/)?.[1] :
    /^(?:luxury\.)?tatacliq\.com$/.test(host) ? path.match(/\/p-(mp\d+)\/?$/i)?.[1] :
    host === 'myntra.com' ? path.match(/\/(\d+)\/buy\/?$/)?.[1] :
    host === 'meesho.com' ? path.match(/\/p\/([a-z0-9]+)\/?$/i)?.[1] :
    host === 'nykaa.com' ? path.match(/\/p\/(\d+)\/?$/)?.[1] :
    /^amazon\./.test(host) ? path.match(/^\/dp\/([A-Z0-9]{10})$/)?.[1] :
    path.match(/^(?:\/collections\/[^/]+)?\/products\/([\w-]+)\/?$/)?.[1];
  const id = match && /^[\w-]{2,150}$/.test(match) ? match : null;
  const key = id ? JSON.stringify([u.protocol,host,id,u.search]) : input;
  return {host,id,key:createHash('sha256').update(key).digest('hex')};
}
