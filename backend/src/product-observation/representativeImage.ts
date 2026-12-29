import { publicImageUrl } from '../public-stash/publicMedia';
import { assessMerchantIdentity } from '../product-intelligence/verification/merchantEvidence';
import { photoReference, photoKey, type PhotoRequest } from './modelPhoto';
import type { SearchCandidate } from '../product-intelligence/domain/types';
import {observationFromEvidence} from './contract';
import {attributionLink} from '../place/photos/contract';

type Photo = {id:string;name:string;category:string;image_url:string|null;metadata?:Record<string,any>|null};
export type RepresentativeImage = {uri:string;catalogId:string;role:'similar'};

export function permittedRepresentative(uri:unknown): string|null {
  const safe=attributionLink(uri);
  if (!safe || !publicImageUrl(safe)) return null;
  const url=new URL(safe);
  const allowed=(process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS??'').split(',').map(host=>host.trim().toLowerCase());
  return !url.search && !url.hash && allowed.includes(url.hostname) ? safe : null;
}

// Catalog candidates have already been selected by verified status and category.
// Require the product type and all observed distinguishing features in the title.
export function representativeImage(evidence:unknown, category:string|null, rows:Photo[]):RepresentativeImage|null {
  const observed=observationFromEvidence(evidence);
  if(!observed?.productType || !category) return null;
  const attributes=observed.attributes.filter(a=>a.origin==='observed' && ['colour','color','style','material','fit','pattern','shape'].includes(a.attribute));
  if(!attributes.length) return null;
  const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  for(const row of rows) {
    const uri=permittedRepresentative(row.image_url);
    const provenance=row.metadata?.field_provenance?.heroImage;
    if (!uri || row.category!==category || provenance?.source!=='merchant' || provenance.value!==uri) continue;
    const title=' '+normalize(row.name)+' ';
    if ([observed.productType,...attributes.map(a=>a.value)].every(v=>title.includes(' '+normalize(v)+' ')))
      return {uri,catalogId:row.id,role:'similar'};
  }
  return null;
}

// Display only. Neither an offer nor a catalog binding can be created here.
export function merchantIllustration(row:PhotoRequest,candidates:SearchCandidate[]) {
  const expected=photoReference(row);
  if(!expected || row.imageUrl)return null;
  for(const candidate of candidates){
    const uri=permittedRepresentative(candidate.displayThumbnail??candidate.image);
    if(!uri || !publicImageUrl(candidate.merchantUrl))continue;
    const label=' '+photoKey(candidate.title)+' ';
    if (!label.includes(' '+photoKey(expected.brand)+' ') ||
        !label.includes(' '+photoKey(expected.model)+' ') ||
        /\b(?:compatible|replacement|case for|accessories|covers?|comparison|versus|vs)\b/i.test(label)) continue;
    const suffix = label.split(' '+photoKey(expected.model)+' ')[1] ?? '';
    if (/^(?:pro|max|plus|ultra|mini|lite|se|gen|generation|[0-9]+(?:st|nd|rd|th)?)\b/i.test(suffix))continue;
    if(!assessMerchantIdentity(expected,candidate).ok)continue;
    return {uri,role:'similar' as const,source:'merchant'};
  }
  return null;
}
