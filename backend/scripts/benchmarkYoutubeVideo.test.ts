import assert from 'node:assert/strict';
import {test} from 'node:test';
import {videoUsage} from './benchmarkYoutubeVideo';
test('direct video records distinct input modalities and flags missing splits or cached input',()=>{
  const usage={promptTokenCount:12,promptTokensDetails:[{modality:'VIDEO',tokenCount:10},{modality:'TEXT',tokenCount:2}],candidatesTokenCount:3,thoughtsTokenCount:4};
  const read=(u:unknown)=>videoUsage({usageMetadata:u},200);
  assert.equal(read(usage).complete,true);
  assert.deepEqual(read(usage).units,{direct_video_input_video:10,direct_video_input_text:2,output:7});
  for(const u of [undefined,{...usage,cachedContentTokenCount:1},{...usage,promptTokenCount:20}]) assert.equal(read(u).complete,false);
});
