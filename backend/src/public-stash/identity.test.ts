import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicStashTitle } from './identity';

test('public title shows one name token and handles whitespace and Unicode', () => {
  assert.equal(publicStashTitle('owner', '  Rishabh   Thakur'), 'Rishabh’s Stash');
  assert.equal(publicStashTitle('owner', 'Zoë-Marie\tSurname'), 'Zoë-Marie’s Stash');
});
test('unavailable names fall back to public handles only', () => {
  for (const name of [null, '  ', 'owner@example.org', 'https://example.org']) {
    assert.equal(publicStashTitle('handle', name), '@handle’s Stash');
  }
  assert.equal(publicStashTitle(), 'Stash');
});
