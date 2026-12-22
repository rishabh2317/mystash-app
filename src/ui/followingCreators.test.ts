import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followingIds, followedCreators } from './followingCreators';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const first = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const second = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const row = { id:first, username:'one', display_name:' First ', profile_photo_url:null, creator_status:'ACTIVE' };

test('following ignores the owner, malformed targets and duplicate edges', () => {
  assert.deepEqual(followingIds([first,owner,first,'invalid',second], owner),[first,second]);
});

test('only active followed profiles appear in follow order, even when the lookup is unordered', () => {
  const result = followedCreators([second, first], [row, {...row,id:owner}, {...row,id:second,username:'two'}]);
  assert.deepEqual(result.map(r=>r.username), ['two','one']);
  assert.equal(result[1].displayName,'First');
  assert.equal(result[1].isFollowing,true);
  for (const creator_status of ['NONE','ONBOARDING','SUSPENDED']) {
    assert.deepEqual(followedCreators([first],[{...row,creator_status}]),[]);
  }
  assert.deepEqual(followedCreators([first],[{...row,username:'  '}]),[]);
  assert.deepEqual(followedCreators([first],[]),[]);
});
