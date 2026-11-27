import assert from 'node:assert/strict';
import {test} from 'node:test';
import {groundObservation,compareAttributes,observationTerms,quantity} from './contract';
import {ProductValidator} from '../products/ProductValidator';
import {mapExtractedProducts} from '../content-source/processing/mapCandidates';
import {ProductNormalizer} from '../product-intelligence/normalizer/ProductNormalizer';
import {buildProductSearchQuery} from '../product-intelligence/search/ProductSearchQueryBuilder';
import {assessProductIdentityCompatibility} from '../product-intelligence/search/productIdentityCompatibility';
const observation={version:1,visibleName:'Chocolate Ice Cream',productType:'food',subcategory:'ice cream',productLine:null,attributes:[
 {attribute:'flavour',value:'chocolate',origin:'source_text'}, {attribute:'net_quantity',value:'500 ml',origin:'source_text'},
 {attribute:'pack_count',value:'2',origin:'source_text'}]};
test('grounded universal attributes survive image validation, persistence and query construction',()=>{
 const o=groundObservation(observation,'Chocolate Ice Cream 500 ml pack 2',[]);assert.ok(o);assert.equal(o.attributes.length,3);
 const [p]=new ProductValidator().validate([{name:'Chocolate Ice Cream',category:'food',brand:'Example',model:null,confidence:.95,sources:['OCR'],evidence:{summary:'label',frames:[],frameCount:0,logoHits:[],ocrMentions:true,transcriptMentions:false,observation:o}}]);
 const [row]=mapExtractedProducts({contentSourceId:'fixture',products:[p],extractionMethod:'ai_extract',processorVersion:'test'});
 assert.deepEqual((row.evidence as any).observation,o);
 const draft={...p,draftId:'x',externalId:'x',evidence:row.evidence};const query=buildProductSearchQuery(draft,new ProductNormalizer().normalize(draft)).query;
 assert.match(query,/500/);assert.match(query,/ml/);assert.match(query,/2/);
});
test('invented citations and private extension attributes cannot enter shopping queries',()=>{
 const o=groundObservation({...observation,attributes:[{attribute:'flavour',value:'mango',origin:'source_text'},{attribute:'colour',value:'red',origin:'observed',frameIndex:3,timestampMs:1}]},'chocolate',[]);assert.deepEqual(o?.attributes,[]);
 assert.deepEqual(observationTerms({observation:{...observation,attributes:[{attribute:'home_address',value:'private canary',origin:'source_text'}]}}),[]);
});
test('unit normalization preserves quantity dimension and pack count',()=>{
 assert.deepEqual(quantity('1L'),quantity('1000 ml'));assert.notDeepEqual(quantity('1kg'),quantity('1000ml'));
 const attr=(value:string)=>({attribute:'net_quantity',value,origin:'source_text' as const});
 assert.equal(compareAttributes([attr('500ml')],[attr('1 L')]),'conflict');
 assert.equal(compareAttributes([attr('500ml')],[attr('500 ml')]),'supported');
});
test('merchant variants reject wrong or unsupported flavour while retaining exact product precision',()=>{
 const expected={brand:'Example',name:'Ice Cream',attributes:[{attribute:'flavour',value:'chocolate',origin:'source_text' as const}]};
 assert.equal(assessProductIdentityCompatibility(expected,{title:'Example chocolate ice cream',brand:'Example'}).ok,true);
 assert.equal(assessProductIdentityCompatibility(expected,{title:'Example mango ice cream',brand:'Example'}).ok,false);
});
