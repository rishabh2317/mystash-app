import {test} from 'node:test';
import assert from 'node:assert/strict';
import {representativeImage} from './representativeImage';

test('representative imagery requires permission, merchant provenance, product type and visually supported attributes', t=>{
  const previous=process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS;
  t.after(()=>{if(previous===undefined) delete process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS; else process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS=previous;});
  const evidence={observation:{version:1,productType:'backpack',attributes:[{attribute:'colour',value:'black',origin:'observed'}]}};
  const url='https://licensed.example.com/pack.jpg';
  const candidate={id:'item',name:'Canvas black backpack',category:'bags',image_url:url,
    metadata:{field_provenance:{heroImage:{source:'merchant',value:url}}}};
  delete process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS;
  assert.equal(representativeImage(evidence,'bags',[candidate]),null);
  process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS='licensed.example.com';
  assert.deepEqual(representativeImage(evidence,'bags',[candidate]),{uri:url,catalogId:'item',role:'similar'});
  for (const row of [{...candidate,name:'Canvas blue backpack'},{...candidate,category:'apparel'},{...candidate,metadata:{}},
    {...candidate,image_url:url+'?token=private'}]) assert.equal(representativeImage(evidence,'bags',[row]),null);
});
