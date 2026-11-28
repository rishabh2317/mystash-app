import type { DiscoveredProductDraft } from '../../product-intelligence/domain/types';
import { ProductNormalizer } from '../../product-intelligence/normalizer/ProductNormalizer';
import { discoveredProductIdentityKey } from '../../product-intelligence/discovered/identity';
import { isQualifyingMerchantSeedUrl, merchantUrlsMatch } from '../../product-intelligence/search/directUrlIdentity';
import type { MerchantEvidence } from '../../product-intelligence/verification/merchantEvidence';
/** Shared identities receive independently acquired merchant facts, never image hints/evidence. */
export function publicMerchantIdentity(input: DiscoveredProductDraft): DiscoveredProductDraft | null {
  const provenance=input.metadata?.field_provenance as Record<string,{source?:string;value?:unknown}> | undefined;
  const fact=(key:string)=>provenance?.[key]?.source==='merchant'?provenance[key].value:null;
  const text=(key:string)=>{const value=fact(key);return typeof value==='string'&&value.length<=300?value.trim():null;};
  const evidence: MerchantEvidence[] = Array.isArray(input.metadata.merchant_evidence) ? input.metadata.merchant_evidence : [];
  const anchor = evidence.find(e => e?.state === 'PAGE_VERIFIED' && e.pageRead === 'READ'
    && e.usable && e.page?.title && typeof input.metadata.merchant_identity_anchor === 'string'
    && merchantUrlsMatch(e.url, input.metadata.merchant_identity_anchor));
  const name=anchor?.page?.title ?? text('title'),brand=anchor?.page?.brand ?? text('brand'),model=anchor?.page?.model ?? text('model'),category=text('category');
  const offer=fact('offer') as {merchantUrl?:unknown;merchant?:unknown;price?:unknown;currency?:unknown}|null;
  // With image URL hints removed before resolution, this fallback is the resolver's
  // independently verified PDP URL. A missing price must not block valid identity.
  const url=anchor?.url ?? (typeof offer?.merchantUrl==='string'?offer.merchantUrl:input.merchantUrl);
  const publicUrl=(value:string)=>{try{const parsed=new URL(value);return ['http:','https:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password&&!/[?&](token|signature)=|find-private-images|\/finds\//i.test(value);}catch{return false;}};
  if(!name||!url||!publicUrl(url)||!isQualifyingMerchantSeedUrl(url))return null;
  const usable = evidence.filter(e => e?.usable && publicUrl(e.url) && (
    e.state === 'PAGE_VERIFIED' && e.pageRead === 'READ' || Boolean(anchor) && e.state === 'DISCOVERY_VERIFIED'));
  const shopping = Array.isArray(input.metadata.shopping_candidates) ? input.metadata.shopping_candidates : [];
  const safeImage=text('heroImage');
  const imageUrl=safeImage&&publicUrl(safeImage)?safeImage:null;
  const normalized=new ProductNormalizer().normalize({draftId:'merchant',externalId:'merchant',name,brand,model,category,confidence:1,merchantUrl:url});
  return {name,brand,model,category,imageUrl,merchantUrl:url,merchant:typeof offer?.merchant==='string'?offer.merchant:null,
    price:(!anchor || merchantUrlsMatch(anchor.url, typeof offer?.merchantUrl === 'string' ? offer.merchantUrl : null)) && typeof offer?.price==='string'?offer.price:null,currency:typeof offer?.currency==='string'?offer.currency:null,
    identityKey:discoveredProductIdentityKey(normalized,url),metadata:{source:'validated_merchant_identity',
      merchant_evidence_version: input.metadata.merchant_evidence_version,
      merchant_requires_page_evidence:true,
      ...(anchor ? { merchant_identity_anchor: anchor.url } : {}),
      merchant_evidence: usable,
      shopping_candidates: shopping.filter((c: {url?: string; merchantEvidence?: MerchantEvidence}) =>
        anchor ? usable.some(e => merchantUrlsMatch(e.url,c?.url)) : c?.merchantEvidence?.state === 'PAGE_VERIFIED' && c.merchantEvidence.pageRead === 'READ'),
      specifications:input.metadata.specifications,
    },matchConfidence:input.matchConfidence,completeness:null};
}
