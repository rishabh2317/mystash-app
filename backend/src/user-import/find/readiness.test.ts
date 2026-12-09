import {test} from 'node:test';
import assert from 'node:assert/strict';
import {schemaReadiness} from './readiness';

test('transient failure recovers without a request or process restart and releases embedded startup',async()=>{
  let attempts=0;
  const timers:Array<()=>void>=[];
  const gate=schemaReadiness(async()=>{if(++attempts===1)throw Error('timeout');},()=>{},fn=>timers.push(fn));
  assert.equal(await gate.available(),false);
  await Promise.all(Array.from({length:50},()=>gate.available()));
  assert.equal(attempts,1);
  timers.shift()!();
  await gate.whenReady;
  assert.equal(await gate.available(),true);
  assert.equal(attempts,2);
});
test('persistent schema mismatch stays closed with one bounded retry timer',async()=>{
  const delays:number[]=[],timers:Array<()=>void>=[];
  const gate=schemaReadiness(async()=>{throw Error('incompatible');},()=>{},(fn,ms)=>{timers.push(fn);delays.push(ms);});
  for(let n=0;n<10;n++){assert.equal(await gate.available(),false);assert.equal(timers.length,1);timers.shift()!();}
  assert.equal(Math.max(...delays),30000);
});
