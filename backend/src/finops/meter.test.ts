import test from 'node:test';
import assert from 'node:assert/strict';
import { measured, withOperation, localEvent, type MeterStore } from './meter';
import { meteredFetch, openAiUsage } from './providers';

function fixture() {
  const rows: Record<string,unknown>[] = [];
  const store: MeterStore = {
    async admit() {},
    async start(row) { if(row.stage === "operation_run") return; rows.push({...row,state:'pending'}); },
    async finish(id,row) { const entry=rows.find(r=>r.id===id); if(entry) Object.assign(entry,row); },
  };
  const run = <T>(id:string, fn:()=>Promise<T>) => withOperation({id,kind:'find',action:'extract'},fn,1,store);
  return {rows,store,run};
}

test('records intent before dispatch, separates parallel operations and retries, never records thrown payload',async () => {
  const f=fixture();
  const send = (id:string) => f.run(id,async () => {
    await assert.rejects(measured('openai','vision',async () => {
      assert.ok(f.rows.some(e=>e.operation_id===id && e.state==='pending'));
      throw Error('private text');
    },()=>({complete:true,units:{}})));
    await measured('openai','vision',async () => 1,()=>({complete:true,units:{output:3}}),1);
  });
  await Promise.all([send('a'),send('b')]);
  assert.equal(f.rows.length,4);
  assert.equal(new Set(f.rows.map(e=>e.id)).size,4);
  assert.equal(f.rows.filter(e=>e.state==='unknown').length,2);
  assert.equal(f.rows.filter(e=>e.provider_retry===1 && e.queue_retry===1).length,2);
  assert.ok(!JSON.stringify(f.rows).includes('private text'));
});

test('failed dispatch persistence prevents call and a lost receipt leaves an unresolved intent',async()=>{
  const f=fixture(); let calls=0;
  f.store.finish=async()=>{throw Error('offline')};
  const run=()=>f.run('a',()=>measured('places','venue_search',async()=>++calls,()=>({complete:true,units:{query:1}})));
  await assert.rejects(run()); assert.equal(f.rows[0].state,'pending');
  f.store.start=async()=>{throw Error('offline')};
  await assert.rejects(run()); assert.equal(calls,1);
});

test('OpenAI counts cached reads and reasoning exactly once and flags missing inputs',()=>{
  const result=openAiUsage({model:'gpt-6-luna',usage:{prompt_tokens:100,completion_tokens:40,total_tokens:140,
    prompt_tokens_details:{cached_tokens:30},completion_tokens_details:{reasoning_tokens:15}}});
  assert.deepEqual(result.units,{input:70,cached:30,output:40});
  assert.equal(result.counters?.reasoning,15);
  assert.equal(openAiUsage({model:'gpt-6-luna'}).complete,false);
});

test('adapters retain response for caller, capture billable units before parsing and omit URLs and content',async()=>{
  const f=fixture();
  await f.run('a',async()=>{
    for(const [provider,body] of [
      ['tavily',{usage:{credits:2},results:['secret']}],
      ['gemini',{usageMetadata:{promptTokenCount:12,candidatesTokenCount:4,thoughtsTokenCount:2,cachedContentTokenCount:3},
        candidates:[{groundingMetadata:{webSearchQueries:['secret','secret']}}]}],
      ['places',{}],['serper',{}],['google_cse',{}],
    ] as const) {
      const response=await meteredFetch(async()=>Response.json(body),provider,'test','query')('https://private.invalid');
      assert.deepEqual(await response.json(),body);
    }
    await meteredFetch(async()=>new Response(null,{status:503}),'places','search','query')('https://private.invalid');
    await localEvent('extraction_cache',{hit:1});
  });
  assert.deepEqual(f.rows[0].units,{credit:2});
  assert.deepEqual(f.rows[1].units,{input:9,cached:3,output:6,grounding:2});
  assert.equal(f.rows[5].state,'unknown'); assert.equal(f.rows[6].provider,'local');
  assert.doesNotMatch(JSON.stringify(f.rows),/secret|private.invalid/);
});
