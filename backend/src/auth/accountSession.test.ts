import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountSessionUser } from './accountSession';

test('verifies identity first, then checks the current database deletion state on every request', async () => {
  let allowed: unknown = true;
  let signedIn = true;
  let dbCalls = 0;
  const client = {
    auth: { getUser: async () => ({data:{ user:signedIn ? {id:'owner'} : null },error:null}) },
    rpc: (name:string) => {
      assert.equal(name,'mystash_session_allowed');
      dbCalls++;
      return { abortSignal: async () => ({data:allowed,error:null}) };
    },
  } as unknown as SupabaseClient;
  assert.equal((await accountSessionUser(client))?.id,'owner');
  allowed=false;
  assert.equal(await accountSessionUser(client),null);
  allowed=null;
  assert.equal(await accountSessionUser(client),null);
  signedIn=false;
  assert.equal(await accountSessionUser(client),null);
  assert.equal(dbCalls,3);
});
