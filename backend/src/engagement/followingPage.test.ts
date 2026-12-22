import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryEngagementRepository } from './InMemoryEngagementRepository';
import { edgePage, followingPage, followingPageSize, readFollowingCursor } from './followingPage';

test('following pages beyond 100 stay owner scoped and do not repeat timestamp ties', async () => {
  const repo = new InMemoryEngagementRepository();
  for (let i=0; i<104; i++) {
    const edge = await repo.upsertActiveEdge({userId:i===103?'other':'me',edgeType:'FOLLOW',objectType:'creator',objectId:String(i)});
    edge.updatedAt='2026-12-22T00:00:00.123456+00:00';
  }
  const seen: string[]=[];
  let cursor;
  do {
    const page = followingPage(await repo.listActiveEdges({userId:'me',edgeType:'FOLLOW',limit:followingPageSize+1,before:cursor}));
    seen.push(...page.following.map(row=>row.creator_id));
    cursor = readFollowingCursor(page.nextCursor);
  } while (cursor && seen.length<150);
  assert.equal(seen.length,103);
  assert.equal(new Set(seen).size,103);
  assert.equal(seen.includes('103'),false);
});

test('invalid follow cursors cannot reach the query filter', () => {
  for (const bad of ['x'.repeat(201), [], 'invalid', Buffer.from('2026-01-01T00:00:00Z|id.or.true').toString('base64url')]) {
    assert.equal(readFollowingCursor(bad),undefined);
  }
});

test('saved collection lookup includes older saves and filters owners and object types before paging', async () => {
  const repo = new InMemoryEngagementRepository();
  for (let i=0; i<105; i++) {
    const edge = await repo.upsertActiveEdge({userId:i===104?'other':'me',edgeType:'SAVE',
      objectType:i===103?'catalog_product':'collection',objectId:String(i)});
    edge.updatedAt='2026-12-22T00:00:00.123456+00:00';
  }
  const query = {userId:'me',edgeType:'SAVE' as const,limit:101};
  const first = edgePage(await repo.listActiveEdges(query),100);
  const second = edgePage(await repo.listActiveEdges({...query,before:readFollowingCursor(first.nextCursor)}),100);
  assert.equal(first.page.length,100);
  assert.equal(second.page.length,3);
  assert.equal(second.nextCursor,null);
  assert.equal(new Set([...first.page,...second.page].map(row=>row.id)).size,103);
  const oldest = second.page[2].objectId;
  const found = await repo.listActiveEdges({...query,collectionIds:[oldest,'103','104']});
  assert.deepEqual(found.map(row=>row.objectId),[oldest]);
});
