import assert from 'node:assert/strict';import {test} from 'node:test';
import {merchantCapability,merchantSearchQueries} from './merchantCapabilities';
import {qualifyMerchantEvidence} from '../verification/merchantEvidence';
import {productBudget,admitProductRequest} from '../budget';
const product={name:'Belgian Chocolate Brownie Ice Cream',brand:'Huber & Holly'};
test('real grocery route shapes never act as competing brands',()=>{
 for(const url of ['https://blinkit.com/prn/huber-holly-belgian-chocolate-brownie-ice-cream-tub/prid/656048','https://www.swiggy.com/stores/instamart/item/P61GXMP4U1']){
 assert.ok(merchantCapability(url));assert.equal(qualifyMerchantEvidence(product,{url,pageRead:'READ',page:{title:'Huber & Holly Belgian Chocolate Brownie Ice Cream Tub',brand:'Huber & Holly'}}).state,'PAGE_VERIFIED');}
});
test('merchant routing is bounded and category/country scoped',()=>{
 assert.equal(merchantSearchQueries('ice cream','IN','food').length,2);
 assert.deepEqual(merchantSearchQueries('ice cream','US','food'),[]);
 assert.ok(merchantSearchQueries('laptop','IN','electronics').every(q=>!q.includes('blinkit')));
});
test('consumer request budget is shared across phases',()=>productBudget.run({consumer:true,started:Date.now(),searches:0,pages:0},()=>{
 for(let i=0;i<3;i++)assert.equal(admitProductRequest('searches'),true);assert.equal(admitProductRequest('searches'),false);
 for(let i=0;i<3;i++)assert.equal(admitProductRequest('pages'),true);assert.equal(admitProductRequest('pages'),false);
}));

test('several identified products share a per-Find provider allowance',async()=>{
 const {withFindBudget,FIND_BUDGET}=await import('../budget');
 await withFindBudget(async()=>{
   for(let n=0;n<3;n++){
     productBudget.run({consumer:true,started:Date.now(),pages:0,searches:0},()=>{
       for(let i=0;i<3;i++) assert.equal(admitProductRequest('pages'),n*3+i<FIND_BUDGET.pages);
     });
   }
 });
});

test('late identity verification inherits its card budget and the existing Find deadline',async()=>{
 const {captureFindBudget,withFindBudget,withProductBudget}=await import('../budget');
 const resume=await withFindBudget(async()=>{
   await withProductBudget('stable-card',true,async()=>{
     for(let i=0;i<3;i++)assert.equal(admitProductRequest('pages'),true);
   });
   return captureFindBudget();
 });
 await resume(()=>withProductBudget('stable-card',true,async()=>assert.equal(admitProductRequest('pages'),false)));
});
