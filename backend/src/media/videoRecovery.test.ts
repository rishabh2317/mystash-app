import assert from 'node:assert/strict';
import { it } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { extractAdaptiveFrames, planStage3Timestamps, representativeTimes, runMediaTool } from './FrameExtractor';
import { decideFindOffers } from '../product-observation/merchantActions';
import { ProductValidator } from '../products/ProductValidator';
import { userIdentityExpectation } from '../product-intelligence/search/pdpSearchHints';
import { textSettlesFindProducts } from '../stages/findEvidence';
import { decodedGtin, readObjectCrops } from './objectCrops';
import { parseJson3Captions } from '../pipeline/youtubeContext';
import { prepareFindHypotheses } from '../stages/findEvidence';
import type { MultimodalContext, ProductCandidate } from '../domain/types';
import { runProgressiveExtract } from '../stages/progressiveExtract';
import type { SupabaseClient } from '@supabase/supabase-js';

it('retains a short spoken model code with its timestamp', () => {
  assert.deepEqual(parseJson3Captions(JSON.stringify({events:[{tStartMs:5000,dDurationMs:1200,segs:[{utf8:'AX705'}]}]})),
    {text:'AX705', cues:[{text:'AX705',startMs:5000,endMs:6200}]});
});

it('allocates a frame to a brief detailed shot and reserves coverage for the final interval', () => {
  const area = 64*36;
  const pixels = Buffer.alloc(area*12);
  for (const sample of [2,6,11]) for (let i=0;i<area;i++) pixels[sample*area+i] = i%2*255;
  assert.deepEqual(representativeTimes(pixels,250,3),[500,1500,2750]);
});

it('extracts real JPEGs from a generated video within the total frame limit', async () => {
  const dir = await mkdtemp(path.join(tmpdir(),'find-clip-'));
  try {
    const videoPath = path.join(dir,'clip.mp4');
    const clip = await runMediaTool('ffmpeg',['-v','error','-f','lavfi','-i','testsrc=size=192x108:rate=10','-t','4','-pix_fmt','yuv420p',videoPath]);
    assert.equal(clip.code,0,clip.stderr);
    const {frames,durationMs} = await extractAdaptiveFrames({videoPath,outDir:path.join(dir,'frames'),ingestId:'test',scanShots:true});
    assert.equal(frames.length,3);
    assert.ok(frames.every(frame => Buffer.from(frame.base64Jpeg!, 'base64').readUInt16BE(0) === 0xffd8));
    const extra = planStage3Timestamps(durationMs,frames,5);
    assert.equal(extra.length,2);
    assert.ok(extra.every(t => frames.every(f => Math.abs(f.timestampMs-t)>=250)));
    assert.deepEqual(planStage3Timestamps(durationMs,frames,2),[]);
    let ocrCalls = 0;
    const first = frames[0];
    const crops = await readObjectCrops({frames,ingestId:'test',traceId:'test'},[
      {label:'watch',confidence:0.95,frameIndex:first.index,timestampMs:first.timestampMs,objectId:'watch',bbox:{x:0,y:0,w:0.4,h:0.4}},
      {label:'bottle',confidence:0.90,frameIndex:first.index,timestampMs:first.timestampMs,objectId:'bottle',bbox:{x:0.6,y:0.6,w:0.4,h:0.4}}
    ],{name:'replay', async extractText(input) {
      ocrCalls++;
      assert.ok(input.frames[0].localPath?.endsWith('crop-watch.jpg'));
      return {meta:{provider:'replay',durationMs:1},lines:[{text:'AX705',confidence:0.9,frameIndex:first.index,timestampMs:first.timestampMs}]};
    }},1);
    assert.equal(ocrCalls,1);
    assert.deepEqual(crops.lines.map(line => [line.objectId,line.text]),[['watch','AX705']]);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

const frame = {index:4,timestampMs:7000,storagePath:'fixture'};
const context: MultimodalContext = {platform:'youtube',externalVideoId:'clip',sourceUrl:'fixture', metadata:{},
  transcript:{text:'',length:0,available:false}, pipelineVersion:'test',providerVersion:'test',frames:[frame],
  media:{objects:['bottle','watch'].map((label,i)=>({objectId:`obj${i}`,label,confidence:0.91,frameIndex:4,timestampMs:7000})),
    ocr:[{text:'4006381333931',decodedGtin:'4006381333931',confidence:1,objectId:'obj0',frameIndex:4,timestampMs:7000}],
    logos:[],scene:{label:'unknown',confidence:0},activities:[],frames:[frame],providerMeta:{}}};
function item(name:string): ProductCandidate {
  return {name,brand:null,model:null,category:'accessories',confidence:0.9,sources:['VISION'],evidence:{
    summary:'',frames:[{frameIndex:4,timestampMs:7000}],frameCount:1,logoHits:[],transcriptMentions:false,ocrMentions:false}};
}

it('admits one checksum-valid decoded barcode and keeps it off the neighboring item', () => {
  assert.equal(decodedGtin('EAN-13:4006381333931'),'4006381333931');
  assert.equal(decodedGtin('EAN-13:4006381333932'),undefined);
  assert.equal(decodedGtin('EAN-13:4006381333931\nEAN-8:96385074'),undefined);
  const products = prepareFindHypotheses([item('Glass bottle'),item('Watch')],context,'s2');
  const [bottle,watch] = new ProductValidator().validate(products,{distinguishModels:true});
  assert.ok(typeof bottle.evidence === 'object' && bottle.evidence.videoIdentityEvidence === 'identifier_only');
  const expectation = userIdentityExpectation({...bottle,draftId:'fixture',externalId:'fixture',
    evidence: typeof bottle.evidence === 'object' ? bottle.evidence : {}});
  assert.equal(expectation.gtin,'4006381333931');
  const url = 'https://store.example/products/glass-bottle';
  const decision = decideFindOffers('fixture','IN',expectation,{
    draftId:'fixture',resolutionStatus:'UNRESOLVED',catalogProductId:null,merchantUrl:null,affiliateUrl:null,
    aiConfidence:0.9,matchConfidence:null,decision:'unresolved',reason:'replay',enqueueBackground:false,
    merchantEvidence:[
      {url,pageRead:'READ', page:{title:'Glass bottle',gtin:'4006381333931'}},
      {url:url+'-other',pageRead:'READ',page:{title:'Glass bottle',gtin:'96385074'}},
      {url:url+'-unread',pageRead:'UNAVAILABLE',discovery:{title:'Glass bottle 4006381333931',provider:'fixture'}}
    ]
  },bottle.evidence.observation ?? null,bottle.evidence.videoIdentityEvidence);
  assert.deepEqual(decision.actions.map(action => action.url),[url]);
  assert.ok(typeof watch.evidence === 'object' && !watch.evidence.videoIdentityEvidence);
});

it('retries uncovered products with sparse frame IDs and skips the cache after partial provider failure', async () => {
  let mediaCalls = 0, reasonCalls = 0, writes = 0;
  const analyzed: number[][] = [];
  const result = await runProgressiveExtract({admin:{} as SupabaseClient,platform:'youtube',externalVideoId:'clip',sourceUrl:'fixture',
    correlationId:'test',traceId:'test',cacheScope:'user-import'}, {
    context:async()=>({title:'',creator:'',description:'',descriptionSource:'none',thumbnailUrl:null,transcript:''}),
    readCache:async()=>null,writeCache:async()=>{writes++; return 'fixture';},
    workDir:async()=>'/no-files',video:{name:'fixture',download:async()=>({localPath:'fixture',durationMs:14000}),cleanup:async()=>{}},
    adaptiveFrames:async()=>({frames:[frame],durationMs:14000}),moreFrames:async()=>[{...frame,index:0,timestampMs:1000}],
    upload:async(_,v)=>({...v,objectPaths:[],sha256s:[]}),
    media:{name:'fixture',async analyze({frames}){analyzed.push(frames.map(f=>f.index));mediaCalls++;
      return {...context.media!,frames,providerMeta:{failed:mediaCalls===1?['ocr']:[]}};}},
    reasoner:{name:'fixture',async reason(){reasonCalls++;return {products:reasonCalls===1?[]:[item('Glass bottle'),item('Watch')],
      places:[],meta:{provider:'fixture',durationMs:0}};}}
  });
  assert.equal(result.kind,'ok');assert.deepEqual(analyzed,[[4],[5]]);assert.equal(writes,0);assert.equal(reasonCalls,3);
});

it('keeps the frame stage open when a caption names a second model omitted by the reasoner', () => {
  const text = 'Watch model AX705 and bottle model BT900';
  const product = { ...item('Watch'), model:'AX705', sources:['METADATA' as const] };
  const [prepared] = prepareFindHypotheses([product],{...context,media:null,metadata:{description:text}},'s1');
  assert.equal(textSettlesFindProducts([prepared],text),false);
  assert.equal(textSettlesFindProducts([prepared],'Watch model AX705'),true);
});
