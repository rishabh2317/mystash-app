import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveShoppingRequestCountry } from './requestCountry';

test('explicit ISO country skips profile reads, verified guests retain locale fallback', async () => {
  const admin = {} as SupabaseClient;
  const req = { query: { country: 'in' }, headers: { 'accept-language': 'en-US' } } as unknown as Request;
  assert.equal(await resolveShoppingRequestCountry(admin, req, 'actor'), 'IN');
  req.query.country = 'invalid';
  assert.equal(await resolveShoppingRequestCountry(admin, req, null), 'US');
});
