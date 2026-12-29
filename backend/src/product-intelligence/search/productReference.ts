import { compareAttributes } from '../../product-observation/contract';
import { isPubliclyRoutableHost } from '../../user-import/domain/hostSafety';
import { assessMerchantIdentity } from '../verification/merchantEvidence';
import { merchantAttributeFacts } from './productIdentityCompatibility';
import type { PdpRankHints } from './PdpRanker';
import type { MerchantPageEvidence } from '../../pipeline/merchantPageEvidence';
import { classifyCandidatePage } from './CandidatePageClassifier';

// Trust explicit publisher domains. The search ranker's brand-substring signal is insufficient here.
const manufacturers: Record<string, string> = {
  oneplus:'oneplus.com', nothing:'nothing.tech', bose:'bose.com', jbl:'jbl.com', sony:'sony.com', apple:'apple.com', samsung:'samsung.com', lenovo:'lenovo.com',
  fitbit:'fitbit.com', google:'google.com', nike:'nike.com', adidas:'adidas.com', zara:'zara.com',
};
const words = (value?: string | null) => (value ?? '').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

export function referencePublisher(raw: string, brand?: string | null) {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const {sourceType,pageType} = classifyCandidatePage({url:raw, expectedBrand:brand});
  if (sourceType === 'SPECIFICATION' && ['PRODUCT','SPECIFICATIONS'].includes(pageType)) return true;
  if (sourceType === 'REVIEW' && pageType === 'REVIEW') return true;
  const domain = manufacturers[words(brand)];
  return !!domain && (url.hostname === domain || url.hostname.endsWith('.'+domain))
    && (['SUPPORT','SPECIFICATIONS','FAQ','MANUAL'].includes(pageType) ||
      url.hostname === 'support.'+domain && pageType === 'PRODUCT')
    && !url.pathname.toLowerCase().endsWith('.pdf');
}

export type ProductReference = { pageUrl:string; image:string|null; description:string|null; specifications:Record<string,string> };

export function matchedReference(pageUrl:string, expected:PdpRankHints, facts:MerchantPageEvidence):ProductReference|null {
  if (!expected.brand || !expected.model || !referencePublisher(pageUrl, expected.brand) || !facts.reference) return null;
  const { title, image, description } = facts.reference;
  const brand = words(expected.brand), model = words(expected.model);
  const pageName = words(title);
  if (/\b(vs|versus|comparison)\b/i.test(title)) return null;
  if (!model || !brand || (words(facts.brand) !== brand && !(' '+pageName+' ').includes(' '+brand+' '))) return null;
  // A family name must not match a longer model (Pro / Max / another generation).
  if (facts.model ? words(facts.model) !== model :
    ![model, brand+' '+model].includes(words(title.split(/\s+[|–—]\s+/)[0]))) return null;
  const page = {title, model:facts.model, brand:facts.brand, gtin:facts.gtin, mpn:facts.mpn, attributes:facts.attributes};
  if (!assessMerchantIdentity(expected,page).ok) return null;
  const required = [...expected.attributes ?? [], ...expected.offerAttributes ?? []];
  const actual = merchantAttributeFacts(required,page);
  if (required.some(attr => compareAttributes([attr],actual) !== 'supported'
    || actual.some(a => a.attribute === attr.attribute && compareAttributes([attr],[a]) === 'conflict'))) return null;
  let photo:string|null = null;
  if (image) {
    try {
      const url = new URL(image,pageUrl);
      if (url.protocol==='https:' && !url.username && !url.password && !url.port && isPubliclyRoutableHost(url.hostname)) photo=url.href;
    } catch { /* An invalid photo does not invalidate independently matched details. */ }
  }
  const specifications = Object.fromEntries((facts.attributes ?? []).map(a=>[a.attribute,a.value]));
  return photo || description || Object.keys(specifications).length ? {pageUrl,image:photo,description,specifications} : null;
}
