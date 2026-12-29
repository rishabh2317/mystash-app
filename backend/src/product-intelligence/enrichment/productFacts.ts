import { validGtin } from '../../product-observation/continuity';
import type { ProductIdentityCandidate } from '../search/productIdentityCompatibility';

export type ProductKey = { brand: string; gtin?: string; mpn?: string };
export type Facts = {
  source: 'icecat' | 'openfoodfacts';
  id: string;
  specs: Record<string, string>;
  image?: string;
};
export const fold = (s: unknown) =>
  typeof s === 'string'
    ? s
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[-\s]+/g, '')
    : '';

export function cleanSpecs(rows: unknown[][]) {
  const specs: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [key, v] of rows) {
    if (
      typeof key !== 'string' ||
      !/^\p{L}[\p{L}\p{N} ()%./+-]{0,55}$/u.test(key.trim()) ||
      key.trim() in Object.prototype ||
      /price|url|link|offer|stock|seller|currency|availability|rating|discount|coupon|warranty|delivery|shipping|model|sku|gtin|mpn|barcode|brand/i.test(
        key,
      ) ||
      (typeof v !== 'string' && typeof v !== 'number')
    )
      continue;
    const value = String(v).trim();
    if (!value || value.length > 140 || /[<>\x00-\x1f]|https?:|www\./i.test(value) || seen.has(fold(key)))
      continue;
    specs[key.trim()] = value;
    seen.add(fold(key));
    if (seen.size === 16) break;
  }
  return specs;
}

export function productKey(page: ProductIdentityCandidate): ProductKey | null {
  const brand = page.brand?.trim();
  if (!brand || !/^\p{L}[\p{L}\p{N} .&'+-]{0,79}$/u.test(brand)) return null;
  const gtin = page.gtin?.trim();
  if (gtin && !validGtin(gtin)) return null;
  const mpn = page.mpn?.trim();
  const validPart =
    mpn && /^(?=.*\d)[a-z0-9][a-z0-9./_-]{3,47}$/i.test(mpn) && !/^0+$/.test(mpn) ? mpn : undefined;
  if (mpn && !validPart) return null;
  return gtin || validPart ? { brand, gtin: gtin || undefined, mpn: validPart } : null;
}

export function parseIcecat(raw: any, key: ProductKey, benchmark = false): Facts | null {
  const data = raw?.data,
    info = data?.GeneralInfo;
  if (
    !info ||
    (!benchmark && data.DemoAccount) ||
    !Number.isSafeInteger(info.IcecatId) ||
    !fold(key.brand) ||
    fold(info.Brand) !== fold(key.brand)
  )
    return null;
  if (
    key.gtin &&
    (!validGtin(key.gtin) ||
      !Array.isArray(info.GTINs) ||
      !info.GTINs.some(
        (x: any) =>
          x?.IsApproved === true &&
          typeof x.GTIN === 'string' &&
          validGtin(x.GTIN) &&
          x.GTIN.padStart(14, '0') === key.gtin!.padStart(14, '0'),
      ))
  )
    return null;
  if ((!key.gtin && !key.mpn) || (key.mpn && fold(info.BrandPartCode) !== fold(key.mpn))) return null;
  const rows: unknown[][] = [];
  for (const group of Array.isArray(data.FeaturesGroups) ? data.FeaturesGroups : []) {
    for (const item of Array.isArray(group?.Features) ? group.Features : [])
      rows.push([item?.Feature?.Name?.Value, item?.PresentationValue]);
  }
  const image = data.Image?.Pic500x500;
  return {
    source: 'icecat',
    id: String(info.IcecatId),
    specs: cleanSpecs(rows),
    ...(typeof image === 'string' &&
      /^https:\/\/images\.icecat\.biz\/img\/[\w./-]+\.(jpg|png|webp)$/i.test(image) &&
      !image.includes('..') && { image }),
  };
}

// Verification only. No OFF database fields or licensed photographs enter the catalog.
export function parseFood(raw: any, key: ProductKey): Facts | null {
  const p = raw?.product;
  if (
    !key.gtin ||
    !validGtin(key.gtin) ||
    raw?.status !== 1 ||
    p?.code !== key.gtin ||
    typeof p.brands !== 'string' ||
    !fold(key.brand) ||
    !p.brands.split(',').some((b: string) => fold(b) === fold(key.brand))
  )
    return null;
  return { source: 'openfoodfacts', id: key.gtin, specs: {} };
}
