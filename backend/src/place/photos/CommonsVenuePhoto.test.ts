import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommonsVenuePhoto } from './CommonsVenuePhoto';
import type { ContentSourcePlaceRecord } from '../domain/types';
import { PlaceLeadPhotoService } from './PlaceLeadPhotoService';
import { PlacePhotoService } from './PlacePhotoService';
import { withOperation, type MeterStore } from '../../finops/meter';
const place = {provider:'google',providerPlaceId:'test',name:'India Gate',latitude:28.6129,longitude:77.2295};
const article = {title:'India Gate',pageimage:'India Gate at sunrise.jpg'};
const file = {imageinfo:[{thumburl:'https://upload.wikimedia.org/example.jpg',thumbwidth:256,thumbheight:160,
  descriptionurl:'https://commons.wikimedia.org/wiki/File:India_Gate_at_sunrise.jpg',
  extmetadata:{LicenseUrl:{value:'https://creativecommons.org/licenses/by/4.0/'},Artist:{value:'Test Photographer'}}}]};
function fixture(first:unknown,second:unknown) {
  const requests:URL[]=[];
  const lookup=new CommonsVenuePhoto(async input=>{
    const url=new URL(String(input));requests.push(url);
    return Response.json({query:{pages:[requests.length===1?first:second]}});
  });
  return {lookup,requests};
}
test('authorized exact-place lookup coalesces and attributes both external attempts',async()=>{
  const {lookup,requests}=fixture(article,file);
  const starts:Record<string,unknown>[]=[];
  const store:MeterStore={admit:async()=>{},start:async row=>{starts.push(row);},finish:async()=>{}};
  await withOperation({id:'presentation-test',kind:'presentation',action:'place_photo'},async()=>{
    const [a,b]=await Promise.all([lookup.lookup(place,256),lookup.lookup(place,256)]);
    assert.deepEqual(a,b); assert.equal(a?.source,'wikimedia');
    assert.equal(a?.attribution.authors[0].name,'Test Photographer');
  },0,store);
  assert.equal(requests.length,2);
  assert.equal(requests[0].searchParams.get('ggscoord'),'28.6129|77.2295');
  assert.deepEqual(starts.filter(s=>s.provider==='wikimedia').map(s=>[s.operation_id,s.stage]),
    [['presentation-test','place_image_candidate'],['presentation-test','place_image_rights']]);
});
test('requires canonical coordinates, an exact venue, a related filename and supported rights',async()=>{
  for(const [candidate,media,count] of [[{...article,title:'India Gate Cafe'},file,1],
    [{...article,pageimage:'Delhi skyline.jpg'},file,1],[article,{imageinfo:[]},2]] as const){
    const {lookup,requests}=fixture(candidate,media);
    assert.equal(await lookup.lookup(place,256),null);assert.equal(requests.length,count);
  }
  const {lookup,requests}=fixture(article,file);
  assert.equal(await lookup.lookup({...place,latitude:null},256),null);assert.equal(requests.length,0);
});
test('authorization precedes discovery and a public miss only uses Google on explicit request',async()=>{
  const {lookup,requests}=fixture({...article,title:'Other venue'},file);let google=0;
  const service=new PlacePhotoService(async user=>user==='owner'?place:null,{photo:async()=>{google++;return null;}},Date.now,lookup);
  assert.equal(await service.read('stranger','x',256),null);assert.equal(requests.length,0);
  await service.read('owner','x',256);assert.equal(requests.length,1);assert.equal(google,0);
  await service.read('owner','x',256,undefined,true);assert.equal(google,1);
});
test('official photo requires the selected branch, approved host and individual file license',async t=>{
  const prev=process.env.FIND_OFFICIAL_PHOTO_HOSTS;
  t.after(()=>{if(prev===undefined) delete process.env.FIND_OFFICIAL_PHOTO_HOSTS; else process.env.FIND_OFFICIAL_PHOTO_HOSTS=prev;});
  process.env.FIND_OFFICIAL_PHOTO_HOSTS='museum.example.org';
  const resource={source:'official',uri:'https://museum.example.org/entrance.jpg',width:256,height:200,
    attribution:{sourceUrl:'https://museum.example.org/entrance',authors:[{name:'Museum'}],licenseUrl:'https://creativecommons.org/licenses/by/4.0/'}};
  const owned={...place,officialPhoto:{providerPlaceId:place.providerPlaceId,resource}};
  const {lookup}=fixture(null,null);
  let google=0;
  const service=new PlacePhotoService(async()=>owned,{photo:async()=>{google++;return null;}},Date.now,lookup);
  assert.equal((await service.read('owner','place',256))?.image?.source,'official');
  assert.equal(google,0);
  owned.officialPhoto.providerPlaceId='other-branch';
  assert.equal((await service.read('owner','place',256))?.image,null);
  assert.equal(google,0);
});

test('matched leads avoid automatic discovery until the user asks for a venue photo', async () => {
  const {lookup,requests}=fixture(article,file);
  const lead = {extractedName:place.name,city:'New Delhi',category:'landmark'} as ContentSourcePlaceRecord;
  let google=0, searches=0;
  const service=new PlaceLeadPhotoService(async()=>lead,{name:'google',search:async()=>{
    searches++;return {ok:true,candidates:[{...place,city:'New Delhi',category:'landmark'}]};
  }},{photo:async()=>{google++;return null;}},Date.now,lookup);
  const publicPhoto=await service.read('owner','lead',256);
  assert.equal(publicPhoto?.image,null);assert.equal(google,0);assert.equal(searches,0);
  await service.read('owner','lead',256,undefined,true);
  assert.equal(google,1);assert.equal(searches,1);assert.equal(requests.length,0);
});
