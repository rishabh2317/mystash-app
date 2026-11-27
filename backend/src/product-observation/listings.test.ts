import assert from 'node:assert/strict';import {test} from 'node:test';
import {qualifiedListings} from './listings';
const expected={name:'Example Chocolate Ice Cream',brand:'Example'};
const url='https://blinkit.com/prn/example-chocolate-ice-cream/prid/123';
test('a readable search listing remains useful without asserting a merchant-page match',()=>{
 const rows=qualifiedListings(expected,[{url,pageRead:'UNAVAILABLE',discovery:{title:'Example Chocolate Ice Cream',provider:'recorded'}}]);
 assert.equal(rows.length,1);assert.equal(rows[0].label,'View listing');assert.match(rows[0].qualification,/variant and delivery/);
 assert.equal('price'in rows[0],false);
});
test('contradictory product or unsafe URL never becomes a qualified listing',()=>{
 assert.deepEqual(qualifiedListings(expected,[{url,pageRead:'READ',page:{title:'Other Vanilla Ice Cream',brand:'Other'},discovery:{title:'Example Chocolate Ice Cream',provider:'recorded'}}]),[]);
 assert.deepEqual(qualifiedListings(expected,[{url:'http://127.0.0.1/products/x',pageRead:'UNAVAILABLE',discovery:{title:'Example Chocolate Ice Cream',provider:'recorded'}}]),[]);
});
