// 1,024 synthetic reader identities share a trusted loopback proxy hop.
// SDK data is a fixture. Database RPC measurements run separately in pgbench.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { registerPublicStashRoutes } from '../src/public-stash/routes';
import { configureTrustedIngress } from '../src/public-stash/trustedIngress';

async function run() {
  delete process.env.REDIS_URL;
  process.env.PUBLIC_STASH_ENABLED='true';
  const publicId='11111111-1111-4111-8111-111111111111';
  let calls=0;
  const db={rpc(name:string) {
    assert.equal(name,'public_stash_read');
    calls++;
    return {abortSignal:async()=>({error:null,data:{curator:{username:'fixture'},counts:{places:0,products:0},items:[]}})};
  }} as unknown as SupabaseClient;
  const app=express();
  configureTrustedIngress(app,'127.0.0.1/32');
  registerPublicStashRoutes(app,{db});
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/public-stashes/'+publicId;
    const timings:number[]=[];
    await Promise.all(Array.from({length:32},async (_,lane)=>{
      for(let i=lane;i<1024;i+=32){
        const start=performance.now();
        const res=await fetch(url,{headers:{'x-forwarded-for':'192.0.'+Math.floor(i/250)+'.'+(i%250+1)}});
        assert.equal(res.status,200);
        assert.equal((await res.json()).publicId,publicId);
        timings.push(performance.now()-start);
      }
    }));
    assert.equal(calls,1024);
    timings.sort((a,b)=>a-b);
    console.log('PASS 1024 synthetic readers, 32 concurrent local HTTP requests, 0 rate rejections, fixture RPC; p95='+
      timings[Math.ceil(timings.length*.95)-1].toFixed(1)+' ms');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
