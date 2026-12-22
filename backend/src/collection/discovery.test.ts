import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoveryQuery } from './discovery';

test('discovery bounds inputs, preserves microseconds and never takes viewer from payload', () => {
  const id = '99999999-0000-0000-0000-000000000001';
  const cursor = { id, at: '2026-12-10T20:11:50.123456+00:00' };
  const body = { cursor, limit: 15, previews: true, viewer: id };
  const query = discoveryQuery('creators', body, null);
  assert.equal(query?.args.p_viewer, null);
  assert.equal(query?.args.p_before, cursor.at);
  for (const limit of [-1, 0, 1.5, 16, '3'])
    assert.equal(discoveryQuery('creators', { ...body, limit }, id), null);
  assert.equal(discoveryQuery('creators', { ...body, cursor: {} }, id), null);
  assert.equal(discoveryQuery('summaries', { ids: [id], shelves: [id] }, id)?.args.p_viewer, id);
  assert.equal(discoveryQuery('summaries', { ids: Array(21).fill(id), shelves: [] }, id), null);
  assert.equal(discoveryQuery('summaries', { ids: [], shelves: Array(9).fill(id) }, id), null);
});
