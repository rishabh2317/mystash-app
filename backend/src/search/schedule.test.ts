import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pageCreatorCollections} from './schedule';
test('creator fan-out reaches every collection after an interrupted 501+ collection read',async()=>{
 const ids=Array.from({length:601},(_,i)=>String(i).padStart(5,'0'));
 const applied=new Set<string>();
 let fail=true;
 const run=()=>pageCreatorCollections(async cursor=>ids.filter(id=>!cursor||id>cursor).slice(0,100),async page=>{
   if(fail&&page[0]===ids[500])throw Error('index offline');
   for(const id of page)applied.add(id);
 });
 await assert.rejects(run(),/offline/);assert.equal(applied.size,500);
 fail=false;await run();assert.deepEqual([...applied],ids);
});

test('OpenSearch keeps a fenced revocation and propagates an unavailable index',async t=>{
 const {OpenSearchIndex}=await import('./index/OpenSearchIndex');
 const index=new OpenSearchIndex({node:'https://fixture.invalid',embeddingSpace:{
   embeddingModelId:'fixture',embeddingVersion:'1',embeddingDimension:8}});
 let status=200;
 t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
   assert.match(url,/version=2000000000000000&version_type=external_gte/);
   assert.deepEqual(JSON.parse(String(options.body)),{id:'fixture',entityType:'creator',searchEligible:false});
   return Response.json({}, {status});
 });
 await index.projectVersion('creator','fixture','2000000000000000',null);
 status=409;await index.projectVersion('creator','fixture','2000000000000000',null);
 status=503;await assert.rejects(index.projectVersion('creator','fixture','2000000000000000',null));
});

test('distinguishes a missing document from an unavailable alias without exposing error payloads', async t => {
  const {OpenSearchIndex}=await import('./index/OpenSearchIndex');
  const index=new OpenSearchIndex({node:'http://localhost:9200',indexPrefix:'test-status',
    embeddingSpace:{embeddingModelId:'fixture',embeddingVersion:'1',embeddingDimension:8}});
  t.mock.method(index,'ensureIndexes',async()=>{});
  let body:unknown={found:false};
  t.mock.method(global,'fetch',async()=>new Response(JSON.stringify(body),{status:404}));
  assert.equal(await index.get('creator','synthetic'),null);
  body={error:{type:'index_not_found_exception',reason:'private fixture canary'}};
  await assert.rejects(index.get('creator','synthetic'), error =>
    error instanceof Error && error.message.includes('404') && !error.message.includes('canary'));
});
