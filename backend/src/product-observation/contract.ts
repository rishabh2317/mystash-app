/** One internal observation contract. Merchant facts and user preferences are separate. */
export type ProductAttribute = {
  attribute: string; value: string; origin: 'observed' | 'source_text';
  frameIndex?: number; timestampMs?: number; scope?:'identity'|'descriptive';
  normalized?:{kind:'quantity';amount:number;dimension:'mass'|'volume';unit:'g'|'ml'};
};
export type ProductObservation = {
  version: 1; visibleName: string | null; productType: string | null; subcategory: string | null;
  productLine: string | null; attributes: ProductAttribute[];
  identifiers:{scheme:'gtin'|'mpn'|'sku';value:string}[];
  identification:'identified'|'partial'|'insufficient';
};
const text = (value: unknown, max = 160): string | null => typeof value === 'string' && value.trim()
  ? value.normalize('NFKC').replace(/[\p{C}]/gu, '').trim().slice(0, max) : null;
export function readObservation(value: unknown): ProductObservation | null {
  if (!value || typeof value !== 'object' || (value as any).version !== 1) return null;
  const row = value as Record<string, unknown>;
  const attributes: ProductAttribute[] = [];
  for (const input of Array.isArray(row.attributes) ? row.attributes.slice(0, 24) : []) {
    if (!input || typeof input !== 'object') continue;
    const key = text(input.attribute, 48), val = text(input.value, 120);
    if (!key || !/^[a-z][a-z0-9_]*$/.test(key) || !val || !['observed', 'source_text'].includes(input.origin)) continue;
    const q=quantity(val);
    attributes.push({ attribute: key, value: val, origin: input.origin,
      scope:input.scope==='identity'?'identity':input.scope==='descriptive'?'descriptive':IDENTITY_ATTRIBUTE_KEYS.has(key)?'identity':'descriptive',
      ...(q?{normalized:{kind:'quantity' as const,...q}}:{}),
      ...(Number.isInteger(input.frameIndex) && input.frameIndex >= 0 ? {frameIndex: input.frameIndex} : {}),
      ...(Number.isFinite(input.timestampMs) && input.timestampMs >= 0 ? {timestampMs: input.timestampMs} : {}) });
  }
  const identifiers=Array.isArray(row.identifiers)?row.identifiers.slice(0,8).flatMap(i=>{
    if(!i||!['gtin','mpn','sku'].includes(i.scheme))return [];
    const value=text(i.value,80);return value&&/^[a-zA-Z0-9 ._-]+$/.test(value)?[{scheme:i.scheme as 'gtin'|'mpn'|'sku',value}]:[];
  }):[];
  return { version: 1, identifiers,identification:text(row.visibleName)?'identified':text(row.productType)?'partial':'insufficient', visibleName: text(row.visibleName), productType: text(row.productType),
    subcategory: text(row.subcategory), productLine: text(row.productLine), attributes };
}
export function observationFromEvidence(evidence: unknown): ProductObservation | null {
  return readObservation(evidence && typeof evidence === 'object' ? (evidence as any).observation : null);
}
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The model proposes facts; the acquired context must independently support them. */
export function groundObservation(value: unknown, sourceText: string, frames: {index:number;timestampMs:number}[],visualFacts:{frameIndex:number;attributes?:Record<string,unknown>}[]=[]): ProductObservation | null {
  const observation = readObservation(value); if (!observation) return null;
  const source = ` ${plain(sourceText)} `;
  const supported = (s: string | null) => !!s && source.includes(` ${plain(s)} `);
  return { ...observation, identifiers:observation.identifiers.filter(i=>supported(i.value)),identification:supported(observation.visibleName)?'identified':observation.productType?'partial':'insufficient', productLine:supported(observation.productLine)?observation.productLine:null, visibleName: supported(observation.visibleName) ? observation.visibleName : null,
    attributes: observation.attributes.filter(a => a.origin === 'source_text' ? supported(a.value)
      : frames.some(f => f.index === a.frameIndex && f.timestampMs === a.timestampMs) && visualFacts.some(f=>f.frameIndex===a.frameIndex&&typeof f.attributes?.[a.attribute]==='string'&&plain(String(f.attributes[a.attribute]))===plain(a.value))) };
}
export const IDENTITY_ATTRIBUTE_KEYS = new Set(['flavour','product_form','net_quantity','pack_count','size','colour','material','dimensions','capacity','concentration','voltage','compatibility','edition','storage','memory']);
const OFFER_ATTRIBUTES = new Set(['net_quantity', 'pack_count', 'size', 'colour']);
export function identityAttributes(evidence: unknown): ProductAttribute[] {
  return observationFromEvidence(evidence)?.attributes.filter(a =>
    a.attribute === 'product_form' || (a.scope === 'identity' && !OFFER_ATTRIBUTES.has(a.attribute))) ?? [];
}

export function offerAttributes(evidence: unknown, category?: string | null): ProductAttribute[] {
  const observation = observationFromEvidence(evidence);
  const apparel = /\b(fashion|apparel|clothing|dress|shirt|jacket|shoes?|footwear|trousers|pants|skirt|jeans|sneakers?|blouse|garment)\b/i
    .test([category, observation?.productType, observation?.subcategory].join(' '));
  return observation?.attributes.filter(a => OFFER_ATTRIBUTES.has(a.attribute)
    && (a.attribute !== 'colour' || apparel)) ?? [];
}
/** Values used for identity and search, never scene-derived user interest hints. */
export function observationTerms(evidence: unknown): string[] {
  const o = observationFromEvidence(evidence);
  return o ? [...(o.productLine ? [o.productLine] : []), ...[...identityAttributes(evidence), ...offerAttributes(evidence)].filter(a=>IDENTITY_ATTRIBUTE_KEYS.has(a.attribute)).map(a => a.value)].slice(0, 12) : [];
}
export type Quantity = { amount: number; dimension: 'mass'|'volume'; unit: 'g'|'ml' };
export function quantity(value: string): Quantity | null {
  const m = value.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(kg|g|mg|ml|l)$/);
  if (!m) return null;
  const factor = {kg:1000,g:1,mg:.001,ml:1,l:1000}[m[2]!]!;
  return {amount:Number(m[1])*factor,dimension:['ml','l'].includes(m[2]!)?'volume':'mass',unit:['ml','l'].includes(m[2]!)?'ml':'g'};
}
const LENGTH_IN_MM: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, inch: 25.4, inches: 25.4 };

function measurement(value: string, units: Record<string, number>): number | null {
  const match = value.trim().toLowerCase().match(/^((?:\d*\.)?\d+)\s*([a-z%]+)$/);
  const factor = match && units[match[2]!];
  return match && factor ? Number(match[1]) * factor : null;
}

export function normalizeFlavour(value: string): string {
  return plain(value.normalize('NFKD').replace(/\p{Mark}/gu, '')).replace(/flavour/g, 'flavor');
}

function comparableAttribute(key: string, value: string): string | number {
  if (key === 'flavour') return normalizeFlavour(value);
  if (key === 'storage') return measurement(value, { gb: 1, tb: 1000 }) ?? plain(value);
  if (key === 'concentration') return measurement(value, { '%': 1 }) ?? value.trim().toLowerCase();
  if (key === 'size') return measurement(value, LENGTH_IN_MM) ?? plain(value);
  if (key === 'material') return plain(value).replace(/\baluminum\b/g, 'aluminium');
  if (key === 'pack_count') return plain(value).match(/^(?:pack of )?(\d+)(?: pack| count| ct)?$/)?.[1] ?? plain(value);
  return plain(value);
}

export function compareAttributes(expected: ProductAttribute[], actual: ProductAttribute[]): 'supported'|'missing'|'conflict' {
  let missing = false;
  for (const e of expected) {
    const candidates = actual.filter(a => a.attribute === e.attribute);
    if (!candidates.length) { missing = true; continue; }
    const equal = candidates.some(a => {
      const x = quantity(e.value), y = quantity(a.value);
      if (x && y) return x.dimension === y.dimension && Math.abs(x.amount - y.amount) < 1e-6;
      const wanted = comparableAttribute(e.attribute, e.value);
      const found = comparableAttribute(a.attribute, a.value);
      return typeof wanted === 'number' && typeof found === 'number'
        ? Math.abs(wanted - found) < 1e-6 : wanted === found;
    });
    if (!equal) return 'conflict';
  }
  return missing ? 'missing' : 'supported';
}
