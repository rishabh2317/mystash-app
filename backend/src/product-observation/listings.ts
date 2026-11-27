import type {MerchantEvidenceInput} from '../product-intelligence/verification/merchantEvidence';
import {qualifyMerchantEvidenceSet} from '../product-intelligence/verification/merchantEvidence';
import type {ProductIdentityExpectation} from '../product-intelligence/search/productIdentityCompatibility';
/** Qualified listing actions do not establish a catalog SKU, price, stock or address availability. */
export function qualifiedListings(expected:ProductIdentityExpectation,evidence:MerchantEvidenceInput[]){
 return qualifyMerchantEvidenceSet(expected,evidence).filter(e=>e.state==='DISCOVERY_VERIFIED').slice(0,3).map(e=>({
   url:e.url,merchant:new URL(e.url).hostname.replace(/^www\./,''),label:'View listing',qualification:'Check variant and delivery at the store',evidence:e,
 }));
}
