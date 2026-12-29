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

test('selects a nearby landmark behind unrelated results and preserves Commons credits',async()=>{
  const pages=[{title:'Nearby event',pageimage:'Concert.jpg'},
    {title:'Sagrada Família',coordinates:[{lat:41.4,lon:2.17}],pageimage:'Sagrada Familia exterior.jpg'}];
  const media={...file.imageinfo[0],thumburl:'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/exterior.jpg/640px-exterior.jpg?utm_source=test',
    descriptionurl:'https://commons.wikimedia.org/wiki/File:Sagrada_Familia_exterior.jpg',
    extmetadata:{...file.imageinfo[0].extmetadata,LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/3.0/de'}}};
  const requests:URL[]=[];
  const lookup=new CommonsVenuePhoto(async input=>{
    const url=new URL(String(input)); requests.push(url);
    return Response.json({query:{pages:url.hostname==='en.wikipedia.org'?pages:[{imageinfo:[media]}]}});
  });
  const venue={name:'Basilica of the Sagrada Familia',latitude:41.4,longitude:2.17};
  const image=await lookup.lookup(venue,640);
  assert.equal(image?.source,'wikimedia');
  assert.ok(image?.source==='wikimedia' && image.attribution.license==='CC BY-SA 3.0 DE');
  assert.equal(image.uri,'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/exterior.jpg/640px-exterior.jpg');
  assert.equal(requests.length,2);
  assert.equal(requests[0].href.includes('Sagrada'),false);
  media.extmetadata.LicenseUrl.value='https://creativecommons.org/licenses/by-nc/4.0/';
  assert.equal(await lookup.lookup(venue,640),null);
  pages.push({...pages[1],pageimage:'Sagrada Familia another.jpg'});
  assert.equal(await lookup.lookup(venue,640),null);
  assert.equal(requests.length,5);
});

test('temporary Wikimedia outage is not a cacheable negative result',async()=>{
  let calls=0;
  const lookup=new CommonsVenuePhoto(async()=>{calls++;return new Response('',{status:429});});
  await assert.rejects(lookup.lookup(place,640),/metadata_unavailable/);
  await assert.rejects(lookup.lookup(place,640),/lookup_busy/);
  assert.equal(calls,1);
});

test('Wikidata fallback requires a unique nearby exact article and passes P18 through Commons rights checks',async t=>{
 const prev=process.env.FIND_WIKIDATA_PHOTOS;
 t.after(()=>{if(prev===undefined)delete process.env.FIND_WIKIDATA_PHOTOS;else process.env.FIND_WIKIDATA_PHOTOS=prev});
 process.env.FIND_WIKIDATA_PHOTOS='true';
 const nearby={title:'India Gate',coordinates:[{lat:place.latitude,lon:place.longitude}],pageprops:{wikibase_item:'Q1234'}};
 let pages=[nearby],licensed=true;
 const hosts:string[]=[];
 const lookup=new CommonsVenuePhoto(async input=>{
   const url=new URL(String(input));hosts.push(url.hostname);
   if(url.hostname==='en.wikipedia.org')return Response.json({query:{pages}});
   if(url.hostname==='www.wikidata.org')return Response.json({claims:{P18:[{rank:'normal',mainsnak:{property:'P18',datatype:'commonsMedia',datavalue:{value:article.pageimage}}}]}});
   return Response.json({query:{pages:licensed?[file]:[]}});
 });
 assert.equal((await lookup.lookup(place,256))?.source,'wikimedia');
 assert.deepEqual(hosts,['en.wikipedia.org','www.wikidata.org','commons.wikimedia.org']);
 licensed=false;assert.equal(await lookup.lookup(place,256),null);
 pages=[nearby,nearby];hosts.length=0;assert.equal(await lookup.lookup(place,256),null);
 assert.deepEqual(hosts,['en.wikipedia.org']);
});
