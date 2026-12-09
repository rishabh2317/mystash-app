import {strict as assert} from 'node:assert';
import {it} from 'node:test';
import {createCartMembershipReader} from './cartMembershipReader';

it('coalesces visible memberships, enforces the request limit and retries a failed read',async()=>{
  const groups:string[][]=[];
  let fail=true;
  const read=createCartMembershipReader(async ids=>{
    groups.push(ids);
    if(fail){fail=false;throw Error('offline');}
    return ids.filter(id=>id.endsWith('0'));
  });
  await assert.rejects(read('10'),/offline/);
  assert.equal(read('10'),read('10'));
  const results=await Promise.all(Array.from({length:650},(_,i)=>read(String(i))));
  assert.equal(results.filter(Boolean).length,65);
  assert.equal(groups.flat().filter(id=>id==='10').length,2);
  assert.ok(groups.every(group=>group.length<=100));
});
