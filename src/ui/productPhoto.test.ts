import {test} from 'node:test';
import assert from 'node:assert/strict';
import {photoSources,usablePhoto} from './productPhoto';

test('bounded same-asset recovery precedes gallery and deduplicates sizes',()=>{
  const photo='https://cdn.example.com/item.png';
  assert.deepEqual(photoSources(photo+'?w=128',[photo,photo+'?token=secret',photo+'?v=2',photo+'?v=3']),
    [photo+'?w=128',photo,photo+'?v=2']);
  assert.deepEqual(photoSources(null, [photo]), [photo]);
  assert.deepEqual(photoSources(null),[]);
  assert.deepEqual(photoSources(photo+'?w=128&sig=test'),[photo+'?w=128&sig=test']);
});
test('only usable native decodes pass, including portrait and landscape photos',()=>{
  assert.ok(usablePhoto({width:1200,height:900}));
  assert.ok(usablePhoto({width:72,height:150}));
  for (const width of [0,1,NaN,Infinity]) assert.equal(usablePhoto({width,height:200}),false);
});
