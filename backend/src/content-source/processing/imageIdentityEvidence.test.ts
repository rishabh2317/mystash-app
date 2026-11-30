import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MediaUnderstandingResult, ProductCandidate } from '../../domain/types';
import { corroboratedImageBrand, groundImageIdentity } from './imageIdentityEvidence';

const candidate: ProductCandidate = {
  brand: 'North Tarn', name: 'North Tarn Ember Fleece Jacket', model: 'EM-502',
  category: 'fashion', confidence: .94, evidence: '', sources: ['VISION'],
};
function media(text: string, objects: MediaUnderstandingResult['objects'] = []): MediaUnderstandingResult {
  return {
    ocr: text ? [{ text, confidence: .8, frameIndex: 0, timestampMs: 0 }] : [],
    objects, frames: [], logos: [], activities: [], scene: { label: '', confidence: 0 }, providerMeta: {},
  };
}

test('accepts reordered label lines from a single OCR annotation', () => {
  assert.equal(groundImageIdentity(candidate, media('Fleece Jacket\nNorth Tarn\nEmber')), 'ocr_label');
});

test('ignores text fragments outside a local window and brand fragments from different phrases', () => {
  assert.equal(groundImageIdentity(candidate, media('North Tarn\nWelcome\nYour cart\nMy orders\nEmber Fleece Jacket')), undefined);
  assert.equal(groundImageIdentity(candidate, media('North branch\nTarn street\nEmber Fleece Jacket')), undefined);
});

test('separates a cross-object hypothesis from a same-object identifier', () => {
  const object = (attributes: NonNullable<MediaUnderstandingResult['objects'][number]['attributes']>) =>
    ({ label: 'jacket', frameIndex: 0, timestampMs: 0, confidence: .99, attributes });
  assert.equal(groundImageIdentity(candidate, media('', [
    object({ brandText: 'North Tarn' }), object({ visibleIdentifier: 'EM-502' }),
  ])), 'visual_hypothesis');
  assert.equal(groundImageIdentity(candidate, media('', [
    object({ brandText: 'North Tarn', visibleIdentifier: 'EM-503' }),
  ])), undefined);
  assert.equal(groundImageIdentity(candidate, media('', [
    object({ brandText: 'North Tarn', visibleIdentifier: 'EM 502' }),
  ])), 'visible_identifier');
});

test('a literal manufacturer code supports retrieval without attributing a brand',()=>{
  const product={brand:null,model:'AX705',name:'Portable recorder',sources:['VISION']} as ProductCandidate;
  const facts={ocr:[{frameIndex:0,text:'Model: AX705'}],objects:[]} as unknown as MediaUnderstandingResult;
  assert.equal(groundImageIdentity(product,facts),'identifier_only');
  assert.equal(groundImageIdentity({...product,model:'AX706'},facts),undefined);
});

test('only a same-frame single-object label corroborated by literal OCR repairs an overlong brand',()=>{
  const object={label:'ice cream',confidence:.96,frameIndex:0,timestampMs:0,attributes:{brandText:'Huber & Holly'}};
  const facts=media('Huber & Holly',[object]);
  assert.equal(corroboratedImageBrand('Chaha Huber & Holly',facts),'Huber & Holly');
  assert.equal(corroboratedImageBrand('Chaha Huber & Holly',media('Other brand',[object])),null);
  assert.equal(corroboratedImageBrand('Chaha Huber & Holly',media('Huber & Holly',[object,object])),null);
});
