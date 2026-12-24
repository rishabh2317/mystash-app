import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectionPath, creatorPath, collectionShareUrl } from './sharePaths';

describe('sharePaths', () => {
  it('builds canonical collection and creator paths', () => {
    assert.equal(
      collectionPath('550e8400-e29b-41d4-a716-446655440000'),
      '/collection/550e8400-e29b-41d4-a716-446655440000',
    );
    assert.equal(creatorPath('@alice'), '/creator/alice');
    assert.equal(creatorPath('bob'), '/creator/bob');
  });
});

it('shares a stable HTTPS collection URL without Expo host, tracking or untrusted paths', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(collectionShareUrl(' '+id+' '), 'https://mystash.in/collection/' + id);
  for (const bad of [id+'?token=x', id+'/more', '', 'https://example.com']) assert.throws(() => collectionShareUrl(bad));
});

it('only accepts an HTTPS origin for staging links', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(collectionShareUrl(id, 'https://stage.example.org'), 'https://stage.example.org/collection/' + id);
  for (const origin of ['http://stage.example.org','https://stage.example.org/path','https://stage.example.org@other.example']) {
    assert.throws(() => collectionShareUrl(id, origin));
  }
});
