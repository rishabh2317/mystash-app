import {merchantIllustration} from './representativeImage';
import type {SearchCandidate} from '../product-intelligence/domain/types';

test('normalizes case and dashes but never borrows another model',async()=>{
 const {db}=mock([{...row,brand:'ACME',model:'Orbit-2'}]);
 assert.ok((await modelPhotos(db,[possible])).has('one'));
 assert.equal((await modelPhotos(db,[{...possible,discoverySeed:{brand:'Acme',model:'Orbit 3'}}])).size,0);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {productPhotoUrl,originalPhotoUrl} from './productPhoto';
import {boundPhotos,modelPhotos, type PhotoRequest} from './modelPhoto';
import type {SupabaseClient} from '@supabase/supabase-js';

const asset = 'https://images.example.com/transform/12345678-1234-1234-1234-123456789abc/front';
const invalid = asset+'?quality=90&io=width:816';
test('repairs the unsupported transform without changing the asset, quality or credentialed URLs',()=>{
  assert.equal(productPhotoUrl(invalid),asset+'?quality=90');
  assert.equal(productPhotoUrl(productPhotoUrl(invalid)),asset+'?quality=90');
  assert.equal(originalPhotoUrl(asset+'?width=128&height=96'),asset);
  for(const url of [invalid+'&token=abc',invalid+'&asset=other',invalid+'#fragment',invalid+'&X-Amz-Signature=a',invalid.replace('https:','http:'),asset+'?io=crop:1','bogus']){
    assert.equal(productPhotoUrl(url),url);
    assert.equal(originalPhotoUrl(url),null);
  }
});
const possible: PhotoRequest={id:'one',title:'Acme Orbit 2',imageUrl:null,discoverySeed:{brand:'Acme',model:'Orbit 2'}};
const row={name:'Acme Orbit Portable Speaker (2nd Gen)',brand:'Acme',model:'Orbit 2',image_url:invalid,hero:{source:'merchant',value:invalid}};
function mock(rows: unknown[]) {
  const filters:unknown[]=[];
  const query={from:()=>query,select:()=>query,eq:(...args:unknown[])=>{filters.push(args);return query;},
    in:()=>query,not:()=>query,order:()=>query,limit:()=>query,abortSignal:async()=>({data:rows})};
  return {db:query as unknown as SupabaseClient,filters};
}
test('one verified batch covers Find and private snapshots without changing matches or offers',async()=>{
  const {db,filters}=mock([row]);
  const requests=[possible,{...possible,id:'saved',discoverySeed:undefined,brand:'Acme'}, {...possible,id:'other',identityKey:'d:123'}];
  const before=JSON.stringify(requests);
  const photos=await modelPhotos(db,requests);
  assert.deepEqual([...photos],[['one',asset+'?quality=90'],['saved',asset+'?quality=90']]);
  assert.deepEqual(filters,[['status','ACTIVE'],['verification_status','VERIFIED']]);
  assert.equal(JSON.stringify(requests),before);
});
test('no substitutions, private media, untrusted provenance or failures leak into the reference',async()=>{
  const secret=asset+'?token=secret';
  const {db}=mock([{...row,brand:'Other'}, {...row,model:'Orbit 3'}, {...row,name:'Acme Orbit III'},
    {...row,hero:null},{...row,hero:{source:'merchant',value:asset}},
    {...row,image_url:secret,hero:{source:'merchant',value:secret}}]);
  assert.equal((await modelPhotos(db,[possible])).size,0);
  assert.equal((await modelPhotos({} as SupabaseClient,[possible])).size,0);
  const unused=mock([row]);
  await modelPhotos(unused.db,[{...possible,exact:true},{...possible,discoverySeed:undefined}]);
  assert.deepEqual(unused.filters,[]);
});

test('merchant thumbnails remain display-only and require approved public assets and the right model',()=>{
 const old=process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS;
 try {
  process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS='images.example.com';
  const hit={displayThumbnail:asset,merchantUrl:'https://www.example.com/product/123',title:'Acme Orbit 2 Speaker'} as SearchCandidate;
  assert.equal(merchantIllustration(possible,[hit])?.role,'similar');
  for(const displayThumbnail of [asset+'?token=test',asset.replace('images.','bad.'),'http://127.0.0.1/test'])
    assert.equal(merchantIllustration(possible,[{...hit,displayThumbnail}]),null);
  for(const title of ['Acme Orbit 22','Acme Orbit 2 Pro','Case for Acme Orbit 2','Other Orbit 2'])
    assert.equal(merchantIllustration(possible,[{...hit,title}]),null);
  assert.equal(merchantIllustration({...possible,exact:true},[hit]),null);
 } finally {
  if(old===undefined)delete process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS;
  else process.env.FIND_REUSABLE_PRODUCT_IMAGE_HOSTS=old;
 }
});

test('reads a newly enriched photo only for the authorized identity and rejects signed URLs',async()=>{
 const id='12345678-1234-1234-1234-123456789abc';
 const query={from:()=>query,select:()=>query,in:()=>query,eq:()=>query,is:()=>query,
  abortSignal:async()=>({data:[{id,image_url:asset},{id:'foreign',image_url:asset}]})};
 const db=query as unknown as SupabaseClient;
 const photos=await boundPhotos(db,[{...possible,identityKey:'d:'+id},{...possible,identityKey:'c:'+id,imageUrl:asset}]);
 assert.deepEqual([...photos],[['d:'+id,asset]]);
 query.abortSignal=async()=>({data:[{id,image_url:asset+'?token=private'}]});
 assert.equal((await boundPhotos(db,[{...possible,identityKey:'c:'+id}])).size,0);
});
