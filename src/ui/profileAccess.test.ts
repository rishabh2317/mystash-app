import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profileAccess } from './profileAccess';

test('only activated creators get the public profile and Studio', () => {
  assert.deepEqual(profileAccess('ACTIVE'), {creator:true, canSetUp:false});
  for (const status of ['NONE','ONBOARDING'] as const) {
    assert.deepEqual(profileAccess(status), {creator:false, canSetUp:true});
  }
  for (const status of ['SUSPENDED',undefined] as const) {
    assert.deepEqual(profileAccess(status), {creator:false, canSetUp:false});
  }
});
