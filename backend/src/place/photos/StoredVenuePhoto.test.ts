import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import type {SupabaseClient} from '@supabase/supabase-js';
import {StoredVenuePhoto} from './StoredVenuePhoto';
import {readPlaceImageResource} from './contract';

const id='7ee32aec-3b1e-465b-9352-aa5dc891d592';
function fixture(){
  const state={public_image_result:null,public_image_lookup_after:''};
  let uploads=0;
  const db={from(){
    let update:Partial<typeof state>|undefined,allowed=true;
    const builder={select(){return builder;}, eq(k:string,v:string){if(k==='public_image_lookup_after')allowed=state.public_image_lookup_after===v;return builder;},
      update(v:Partial<typeof state>){update=v;return builder;},lt(_:string,v:string){allowed=state.public_image_lookup_after<v;return builder;},
      maybeSingle(){if(allowed&&update)Object.assign(state,update);return {data:allowed?state:null,error:null};},
      then(resolve:(v:unknown)=>void){resolve(builder.maybeSingle());}};
    return builder;
  },storage:{from(){return {upload(path:string){uploads++;return {data:{path},error:null};},getPublicUrl(path:string){return {data:{publicUrl:'https://project.supabase.co/storage/v1/object/public/venue-thumbnails/'+path}};}};}}};
  return {db:db as unknown as SupabaseClient,uploads:()=>uploads};
}

test('one stored venue thumbnail serves concurrent and later readers with its original credit',async t=>{
  const {db,uploads}=fixture(), store=new StoredVenuePhoto(db);
  const jpg=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=s=64x32','-frames:v','1','-f','image2pipe','-c:v','mjpeg','pipe:1']);
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(jpg)));
  const original=process.env.SUPABASE_URL;process.env.SUPABASE_URL='https://project.supabase.co';
  t.after(()=>{if(original===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=original;});
  let discoveries=0;
  const discover=async()=>{discoveries++;return readPlaceImageResource({source:'wikimedia',uri:'https://upload.wikimedia.org/test.jpg',width:200,height:100,
    attribution:{sourceUrl:'https://commons.wikimedia.org/wiki/File:Test.jpg',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',authors:[{name:'A Photographer'}]}});};
  const first=await Promise.all(Array.from({length:18},()=>store.resolve(id,'venue',discover)));
  const next=await new StoredVenuePhoto(db).resolve(id,'venue',discover);
  assert.equal(discoveries,1);assert.equal(uploads(),1);assert.deepEqual(first[0],next);
  assert.equal(next?.attribution.authors[0].name,'A Photographer');
  assert.ok(next?.source==='wikimedia'&&next.thumbnailUrl?.includes(id));
  assert.equal(await store.read(id,'another branch'),null);
});

test('a miss suppresses repeat discovery across service instances and stores no image',async()=>{
  const {db,uploads}=fixture();let discoveries=0;
  for(let i=0;i<18;i++)await new StoredVenuePhoto(db).resolve(id,'venue',async()=>{discoveries++;return null;});
  assert.equal(discoveries,1);assert.equal(uploads(),0);
});
