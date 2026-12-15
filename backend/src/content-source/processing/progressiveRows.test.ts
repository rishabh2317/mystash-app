import assert from 'node:assert/strict';
import {test} from 'node:test';
import {progressiveRows} from './progressiveRows';
import {mapExtractedProducts} from './mapCandidates';
import type {ContentSourceProductRecord} from '../domain/types';

const frame='asset:11111111-1111-4111-8111-111111111111';
function row(name:string,x:number,model:string|null=null, extras:Record<string,unknown>={}) {
  return mapExtractedProducts({contentSourceId:'source',extractionMethod:'ai_extract',processorVersion:'test',
    products:[{name,brand:null,model,category:'bags',evidence:{objectRegions:[{frame,box:{x,y:0.1,w:0.25,h:0.5}}],
      objectIds:['f0-o0'],...extras}}]})[0]!;
}
const stored=(r:ReturnType<typeof row>,id='stable'):ContentSourceProductRecord=>({...r,id,externalId:id,createdAt:'t',updatedAt:'t',schemaVersion:1,
  catalogProductId:null,discoveredProductId:null});
const generic=stored(row('Black backpack',0.1));
const exact=row('Black backpack model 24',0.1,'Model 24');
test('reordered detections can refine the same immutable crop and preserve prior source evidence',()=>{
  const before={...generic,image:'https://example.org/preview.jpg',sources:['VISION']};
  const [after]=progressiveRows([before],[{...exact,sources:['OCR'],evidence:{...exact.evidence,objectIds:['f0-o7']}}]);
  assert.equal(after.externalId,before.externalId);
  assert.deepEqual(after.sources,['VISION','OCR']);
  assert.equal(after.image,before.image);
  const canonical={...stored(after,before.id),catalogProductId:'catalog-id'};
  const [replayed]=progressiveRows([canonical],[generic]);
  assert.equal(replayed.externalId,before.externalId);
  assert.equal(replayed.model,'Model 24');
});
test('an ordinal, model-local object ID, merchant SKU or conflicting size cannot bridge different observations',()=>{
  const observation=(size:string)=>({version:1,attributes:[{attribute:'size',value:size,origin:'observed',scope:'identity'}],
    identifiers:[{scheme:'sku',value:'12345'}]});
  const differentFrame={objectRegions:[{frame:frame.replace('1111','2222'),box:{x:.1,y:.1,w:.25,h:.5}}]};
  for(const [before,next] of [
    [generic,row('Other backpack',.65,'Model 24')],
    [generic,row('Other backpack',.1,'Model 24',differentFrame)],
    [stored(row('Backpack',.1,null,{objectRegions:[],observation:observation('M')})),row('Named backpack',.1,'M24',{objectRegions:[],observation:observation('M')})],
    [stored(row('Backpack',.1,null,{observation:observation('M')})),row('Named backpack',.1,'M24',{observation:observation('L')})],
    [generic,{...exact,contentSourceId:'another-source'}],
  ] as const) {
    assert.notEqual(progressiveRows([before],[next])[0].externalId,before.externalId);
  }
});
test('two plausible predecessors or successors never transfer a private finding',()=>{
  const duplicate=stored(row('Other backpack',.1),'other');
  assert.ok(![generic.externalId,duplicate.externalId].includes(progressiveRows([generic,duplicate],[exact])[0].externalId));
  const ambiguous=progressiveRows([generic],[exact,row('Another exact backpack',.11,'Model 25')]);
  assert.ok(ambiguous.every(p=>p.externalId!==generic.externalId));
  assert.notEqual(ambiguous[0].externalId,ambiguous[1].externalId);
  const saved=[generic,...ambiguous.map(p=>stored(p,p.externalId))];
  const replay=progressiveRows(saved,[row('Another exact backpack',.11,'Model 25'),exact]);
  assert.deepEqual(replay.map(p=>p.externalId),[ambiguous[1].externalId,ambiguous[0].externalId]);
});

test('a unique title-grounded replay keeps the finding ID across metadata descriptions',()=>{
  const name='Thomas Shelby Aroma Diffuser', title='The Coolest Thomas Shelby Aroma Diffuser You’ll Ever See';
  const metadata=(attribute?:string,value?:string)=>({...generic,name,brand:null,model:null,category:'home',
    sources:['METADATA'],evidence:{observation:{version:1,productType:'aroma diffuser',attributes:attribute
      ? [{attribute,value,scope:'identity',origin:'source_text'}] : []}}});
  const before=stored(metadata(),'original'), next={...metadata('edition','Thomas Shelby'),externalId:'new'};
  assert.equal(progressiveRows([before],[next],title)[0].externalId,'original');
  const shorter={...next,evidence:{observation:{...next.evidence.observation,productType:'diffuser'}}};
  assert.equal(progressiveRows([before],[shorter],title)[0].externalId,'original');
  assert.equal(progressiveRows([before],[{...shorter,category:'electronics'}],title)[0].externalId,'new');
  const sizeA=stored(metadata('net_quantity','200 ml'),'small'),sizeB={...metadata('net_quantity','400 ml'),externalId:'large'};
  assert.equal(progressiveRows([sizeA],[sizeB],title)[0].externalId,'large');
  assert.equal(progressiveRows([before],[sizeB],title)[0].externalId,'large');
  assert.equal(progressiveRows([before],[next],'A different video')[0].externalId,'new');
  const pair=progressiveRows([before],[next,{...next,externalId:'other',position:2}],title);
  assert.ok(pair.every(row=>row.externalId!=='original'));
});
