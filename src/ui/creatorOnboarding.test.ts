import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { creatorProfilePatch, readCreatorDraft } from './creatorOnboarding';

const profile = { displayName: 'Sydney', bio: null, websiteUrl: null, avatarUrl: null };
const draft = { name: 'Sydney', bio: '', photo: '' };

describe('creator setup', () => {
  it('restores edits including a temporarily empty required field', () => {
    const editing = { ...draft, name: '', bio: 'Coffee finds' };
    assert.deepEqual(readCreatorDraft(JSON.stringify(editing)), editing);
    for (const invalid of [null, '{', '{}', JSON.stringify({ ...draft, photo: null })]) {
      assert.equal(readCreatorDraft(invalid), null);
    }
  });

  it('requires only a nonblank display name and omits skipped optional fields', () => {
    assert.deepEqual(creatorProfilePatch(draft, profile), {});
    assert.deepEqual(creatorProfilePatch({ ...draft, name: ' Pat ' }, profile), { displayName: 'Pat' });
    assert.throws(() => creatorProfilePatch({ ...draft, name: '  ' }, profile), /display name/);
  });

  it('can remove or update optional profile data explicitly', () => {
    assert.deepEqual(
      creatorProfilePatch({ ...draft, photo: 'image' }, { ...profile, bio: 'Previous bio' }),
      {
        bio: null,
        profilePhotoUrl: 'image',
      },
    );
  });

  it('restores earlier drafts without publishing the retired public link', () => {
    assert.deepEqual(readCreatorDraft(JSON.stringify({ ...draft, link: 'https://example.com' })), draft);
  });
});
