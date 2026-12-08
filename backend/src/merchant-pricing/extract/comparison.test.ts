import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractJsonLdPrice } from './jsonLd';

const offer={'@type':'Offer',price:'199',priceCurrency:'INR',itemCondition:'https://schema.org/NewCondition',
  eligibleRegion:'IN',availability:'https://schema.org/InStock'};
function read(offers:unknown,gtin='00012345678905') {
  return extractJsonLdPrice('<script type="application/ld+json">'+JSON.stringify({'@type':'Product',gtin,offers})+'</script>');
}
test('a comparable offer requires a valid retail GTIN, condition, market, currency and single unambiguous price',()=>{
 assert.equal(read(offer)?.comparisonKey,'00012345678905:NewCondition:IN:INR');
 for(const candidate of [{...offer,eligibleRegion:null},{...offer,itemCondition:null},{...offer,price:'99-199'},
   {...offer,availability:'OutOfStock'},{...offer,eligibleQuantity:{minValue:2}},[offer,offer]]) {
   assert.equal(read(candidate)?.comparisonKey,undefined);
 }
 assert.equal(read(offer,'00012345678906')?.comparisonKey,undefined);
});
