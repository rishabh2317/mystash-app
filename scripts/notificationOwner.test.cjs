const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('an account switch fences pending inbox reads, open and mark-all before transport', async t => {
  let owner='alice';
  const path=require.resolve('../src/services/supabase.ts');
  const mock = new Module(path);
  mock.exports={supabase:{auth:{getSession:async()=>({data:{session:{user:{id:owner},access_token:owner}}})}}};
  require.cache[path]=mock;
  t.after(()=>{delete require.cache[path];});
  const calls=[];
  t.mock.method(global,'fetch',async (url,init)=>{
    calls.push(init.headers.Authorization);
    return new Response(JSON.stringify({items:[],updated:1,unread:0}));
  });
  process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL='https://fixture.invalid';
  const api=require('../src/services/notificationsApi.ts');
  await api.listNotifications({owner:'alice'});
  owner='bob';
  for(const action of [
    ()=>api.listNotifications({owner:'alice'}),
    ()=>api.fetchUnreadCount('alice'),
    ()=>api.markNotificationsRead({all:true,before:'cursor'},'alice'),
    ()=>api.markNotificationsSeen('cursor','alice'),
    ()=>api.recordNotificationOpened('old-item',undefined,'alice'),
  ]) await assert.rejects(action(),/account changed/);
  await api.fetchUnreadCount('bob');
  assert.deepEqual(calls,['Bearer alice','Bearer bob']);
});
