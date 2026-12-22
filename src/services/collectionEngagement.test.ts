import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EngagementStore } from './engagementStore';
import { savedMembership } from './savedMembership';

test('a grid shares bounded save requests, without treating partial results as unsaved', async () => {
  const sizes: number[] = [];
  const read = savedMembership(async ids => {
    sizes.push(ids.length);
    return {ids:ids.filter(id => Number(id)%2 === 0), truncated:false};
  });
  const states = await Promise.all(Array.from({length:85}, (_,i) => read(String(i))));
  assert.deepEqual(sizes,[40,40,5]);
  assert.deepEqual(states,Array.from({length:85}, (_,i) => i%2===0));
  const old = savedMembership(async () => ({ids:['present'], truncated:true}));
  assert.equal(await old('present'),true);
  await assert.rejects(old('unknown'), /Incomplete/);
});

test('a delayed save list cannot restore an unsaved bookmark even after the tile unmounts',async () => {
  const changes: unknown[] = [];
  const saves = new EngagementStore('me', {read: async()=>true, write:async()=>{},failed: error => {throw error;}});
  saves.onMembershipChange((id,active)=>changes.push([id,active]));
  saves.seedActive(['a'],0);
  const version = saves.version;
  const close = saves.subscribe('a',()=>{});
  const done = saves.set('a',false);
  assert.equal(saves.confirmedDelta('a'),0);
  close();
  await done;
  assert.equal(saves.confirmedDelta('a'),-1);
  saves.seedActive(['a'],version);
  assert.deepEqual(saves.snapshot('a'),{active:false,pending:false,delta:-1});
  assert.deepEqual(changes,[['a',false]]);
});

test('like counts reconcile with server after reversal on another screen while the first write is pending',async()=>{
  const calls: unknown[] = [];
  const likes = new EngagementStore('me',{
    read:async()=>({active:false,count:10}),
    write:async(id,next,surface)=>{calls.push([id,next,surface]);return next ? 13 : 12;},
    failed: error => {throw error;},
  });
  await likes.refresh('video');
  const done = likes.set('video',true,'watch');
  assert.equal(likes.snapshot('video').count,11);
  await Promise.resolve();
  void likes.set('video',false,'search');
  assert.equal(likes.snapshot('video').count,10);
  await done;
  assert.deepEqual(calls,[['video',true,'watch'],['video',false,'search']]);
  assert.deepEqual(likes.snapshot('video'),{active:false,count:12,delta:0,pending:false});
});

test('a lost Like response is reconciled without a second Like or double increment',async()=>{
  let liked = false;
  const likes = new EngagementStore('me',{
    read:async()=>({active:liked,count:liked?7:6}),
    write:async()=>{liked=true;throw Error('lost response');},
    failed: error => {throw error;},
  });
  await likes.refresh('video');
  await likes.set('video',true);
  assert.deepEqual(likes.snapshot('video'),{active:true,count:7,delta:1,pending:false});
});
