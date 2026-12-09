import {test} from 'node:test';
import assert from 'node:assert/strict';
test('legacy publication delegates identity, replay key and payload to the fenced first-party route',async()=>{
 const {forwardPublication}=await import('../../supabase/functions/_shared/forwardPublication');
 const seen:Request[]=[];
 const send:typeof fetch=async(url,init)=>{seen.push(new Request(url,init));return Response.json({ok:true},{status:201});};
 const body={ingest_id:'fixture',reject_all:true};
 const response=await forwardPublication('https://fixture.invalid',body,'Bearer fixture','replay',send);
 assert.equal(response.status,201);assert.equal(seen[0].url,'https://fixture.invalid/publish');
 assert.deepEqual(await seen[0].json(),body);assert.equal(seen[0].headers.get('Authorization'),'Bearer fixture');
 assert.equal(seen[0].headers.get('Idempotency-Key'),'replay');assert.equal(seen[0].redirect,'error');
 await assert.rejects(forwardPublication('http://invalid.test',body,'Bearer fixture',null,send));assert.equal(seen.length,1);
});
