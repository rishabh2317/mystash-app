import Redis from 'ioredis';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {sharedRefresh} from '../src/merchant-pricing/sharedRefresh';

async function main(){
 const socket=process.argv[2];
 assert.match(socket,/^\/tmp\/finops-[\w-]+\/pool-test\.sock$/);
 const replicas=[new Redis(socket),new Redis(socket)];
 const fallback={offerId:'fixture',merchantName:null,merchantUrl:'https://fixture.invalid',price:null,currency:null,
   availability:null,fetchedAt:null,source:'fallback',status:'unavailable'} as const;
 let calls=0,peak=0,active=0;
 const refresh=(i:number,key:string,currency:string)=>sharedRefresh(replicas[i%2],key,'fixture.invalid',2,3000,8000,
   fallback,async()=>{calls++;peak=Math.max(peak,++active);await delay(60);active--;
     return {...fallback,source:'live',status:'success',price:'1',currency};});
 try{
   await Promise.all(replicas.map(r=>r.ping()));
   const hot=await Promise.all(Array.from({length:12},(_,i)=>refresh(i,'same-IN','INR')));
   assert.equal(calls,1);assert.ok(hot.every(r=>r.currency==='INR'));
   const us=await refresh(0,'same-US','USD');assert.equal(us.currency,'USD');
   await Promise.all(Array.from({length:30},(_,i)=>refresh(i,'offer-'+i,'USD')));
   assert.equal(peak,2);
   console.log('PASS two Redis clients coalesce one hot merchant refresh, keep markets separate and cap concurrent offers');
 }finally{await Promise.all(replicas.map(r=>r.quit()));}
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
