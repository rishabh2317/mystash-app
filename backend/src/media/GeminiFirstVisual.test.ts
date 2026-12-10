import assert from 'node:assert/strict';
import {it} from 'node:test';
import {GeminiFirstVisual, parseVisualFacts} from './GeminiFirstVisual';
import {buildVisualRequest,validVisualImages} from './geminiVisualRequest';
import {groundVisualPlaces} from './visualPlaceEvidence';
import {withOperation,type MeterStore} from '../finops/meter';
import {importWorkContext} from '../user-import/workContext';

const input={ingestId:'source',traceId:'trace',frames:[{index:4,timestampMs:11000,storagePath:'',base64Jpeg:'/9j/AAAA'}]};
const object={label:'cafe',confidence:0.81,identifierRecovery:false,box:[50,80,950,990],text:['Blue Cafe','Church Street'],logos:[],
  attributes:[{key:'branch',value:'Church Street'},{key:'city',value:'Delhi'}]};
const row={index:4,text:[],logos:[],objects:[object,{...object,label:'store',text:['Market Street']} ]};
const reply={frames:[row],coverage:'complete',scene:{label:'storefronts',environment:'outdoors',confidence:0.76},activities:[]};
const parse=(v:unknown=reply)=>parseVisualFacts(v,input.frames);
it('validates coverage, geometry and source frame identity, strips image bytes and preserves object-owned OCR',()=>{
  const facts=parse();
  assert.equal(facts.ocr[1].objectId,'f4-o0');
  assert.equal(facts.ocr[1].timestampMs,11000);
  assert.equal(facts.objects[0].attributes?.branch,'Church Street');
  assert.equal(facts.objects[0].attributes?.city,undefined);
  assert.equal(JSON.stringify(facts).includes('/9j/'),false);
  for(const value of [{...reply,coverage:'needs_recovery'},{...reply,frames:[]},{...reply,frames:[{...row,index:3}]},
    {...reply,frames:[{...row,logos:null}]},{...reply,frames:[{...row,objects:[{...object,box:[0,0,0,0]}]}]}]) assert.throws(()=>parse(value));
  const place={name:'Blue Cafe',category:'cafe',locality:'Market Street',city:'Mumbai',region:null,country:null,
    mentionedAddress:null,confidence:0.7,sources:['VISION'],evidence:{branch:'Church Street'}};
  const [venue]=groundVisualPlaces([place],facts,'Blue Cafe in Mumbai');
  assert.equal(venue.locality,null);assert.equal(venue.city,'Mumbai');assert.equal(venue.evidence.branch,'Church Street');
});
it('sends only bounded inline JPEGs and the server-owned contract',()=>{
  assert.equal(validVisualImages([{index:1,jpeg:'https://example.org'}]),false);
  assert.equal(validVisualImages([{index:1,jpeg:'/9j/AAAA'},{index:1,jpeg:'/9j/AAAA'}]),false);
  assert.equal(buildVisualRequest([{index:4,jpeg:'/9j/AAAA'}]).contents[0].parts.length,3);
});
it('meters one primary call, falls back once on incomplete facts, and stops on cancellation or safety block',async(t)=>{
  const original={flag:process.env.FIND_GEMINI_VISUAL_FIRST,meter:process.env.FINOPS_METERING_ENABLED,
    region:process.env.FIND_GEMINI_REGIONAL_WORKER,key:process.env.GEMINI_API_KEY};
  for(const [k,v] of Object.entries({FIND_GEMINI_VISUAL_FIRST:'true',FINOPS_METERING_ENABLED:'true',FIND_GEMINI_REGIONAL_WORKER:'false',GEMINI_API_KEY:'test'}))process.env[k]=v;
  t.after(()=>{for(const [k,v] of Object.entries({FIND_GEMINI_VISUAL_FIRST:original.flag,FINOPS_METERING_ENABLED:original.meter,FIND_GEMINI_REGIONAL_WORKER:original.region,GEMINI_API_KEY:original.key})){
    if(v===undefined)delete process.env[k];else process.env[k]=v;
  }});
  let coverage='complete',reason='STOP',fallbacks=0;
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({candidates:[{finishReason:reason,content:{parts:[{text:JSON.stringify({...reply,coverage})}]}}],
    usageMetadata:{promptTokenCount:900,candidatesTokenCount:50}}));
  const events:Record<string,unknown>[]=[];
  const store:MeterStore={admit:async()=>{},start:async e=>{events.push(e);},finish:async(id,e)=>{Object.assign(events.find(v=>v.id===id)!,e);}};
  const provider=new GeminiFirstVisual({name:'existing',analyze:async()=>{fallbacks++;return parse();}});
  const run=()=>withOperation({id:'root',kind:'find',action:'extract'},()=>provider.analyze(input),0,store);
  await run();assert.equal(fallbacks,0);
  coverage='needs_recovery';await run();assert.equal(fallbacks,1);
  reason='SAFETY';await assert.rejects(run);assert.equal(fallbacks,1);
  const controller=new AbortController();controller.abort();
  await assert.rejects(importWorkContext.run({sourceId:'s',attemptId:'a',signal:controller.signal},run));
  assert.equal(fetch.mock.callCount(),3);
  const attempts=events.filter(e=>e.stage==='find_visual_frames');
  assert.equal(attempts.length,3);assert.ok(attempts.every(e=>e.operation_id==='root'));
  assert.deepEqual(attempts[0].units,{input:900,cached:0,output:50});
});

it('preserves object confidence and separates scene environment from activity',()=>{
  const facts=parse({...reply,activities:[{label:'shopping',confidence:0.72}]});
  assert.equal(facts.objects[0].confidence,0.81);
  assert.equal(facts.scene.environment,'outdoors');
  assert.equal(facts.activities[0].confidence,0.72);
  assert.throws(()=>parse({...reply,frames:[{...row,objects:[{...object,confidence:2}]}]}));
  assert.throws(()=>parse({...reply,frames:[{...row,objects:[{...object,identifierRecovery:null}]}]}));
});

it('recovers only omitted frames of a sparse Reel batch without re-analyzing the covered frame', async t=>{
  const flags=['FIND_GEMINI_VISUAL_FIRST','FINOPS_METERING_ENABLED'] as const;
  for (const key of flags) { const original=process.env[key]; process.env[key]='true';t.after(()=>{if(original===undefined)delete process.env[key];else process.env[key]=original;}); }
  const second={...input.frames[0],index:6,timestampMs:15000};
  const frames=[...input.frames,second], seen:number[][]=[];
  const first=parseVisualFacts({...reply,frames:[row,{index:6,objects:[],logos:[],text:[]}]},frames);
  const provider=new GeminiFirstVisual({name:'legacy',async analyze(batch){
    seen.push(batch.frames.map(f=>f.index));
    return parseVisualFacts({...reply,frames:[{...row,index:6,objects:[{...object,label:'cricket bat'}]}]},batch.frames);
  }},async()=>first);
  const store:MeterStore={admit:async()=>{},start:async()=>{},finish:async()=>{}};
  const out=await withOperation({id:'root',kind:'find',action:'extract'},()=>provider.analyze({...input,frames}),0,store);
  assert.deepEqual(seen,[[6]]);
  assert.deepEqual(out.objects.map(o=>[o.label,o.frameIndex]),[['cafe',4],['store',4],['cricket bat',6]]);
  assert.equal(out.frames.length,2);
});
