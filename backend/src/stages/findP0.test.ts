import { it } from 'node:test';
import assert from 'node:assert/strict';
import { mapExtractedProducts } from '../content-source/processing/mapCandidates';
import {
  withFindBudget,
  planFindProducts,
  hasPendingFindProducts,
  withProductBudget,
  admitProductRequest,
} from '../product-intelligence/budget';
import { SupabaseImportProgressRepository } from '../user-import/ImportProgressRepository';
import type { SupabaseClient } from '@supabase/supabase-js';

it('persists finite numeric prices including zero without losing the rest of a video', () => {
  const rows = mapExtractedProducts({
    contentSourceId: 'id',
    processorVersion: 'test',
    extractionMethod: 'ai_extract',
    products: [50000, 0, -1, NaN, Infinity, '  ₹15  ', null].map((price) => ({
      price,
      name: 'Red sneakers',
    })),
  });
  assert.deepEqual(
    rows.map((r) => r.price),
    ['50000', '0', null, null, null, '₹15', null],
  );
});
it('reserves merchant reads and searches for later cards without increasing the Find cap', async () => {
  for (const n of [5, 8])
    await withFindBudget(async () => {
      const ids = Array.from({ length: n }, (_, i) => String(i));
      planFindProducts(ids);
      const used: number[] = [];
      for (const id of ids)
        await withProductBudget(id, true, async () => {
          let reads = 0;
          while (admitProductRequest('pages')) {
            assert.ok(admitProductRequest('searches'));
            reads++;
          }
          assert.ok(!admitProductRequest('searches'));
          used.push(reads);
        });
      assert.deepEqual(used, n === 5 ? [2, 1, 1, 1, 1] : [1, 1, 1, 1, 1, 1, 0, 0]);
    });
});
it('retries one transient renewal and respects a rejected lease immediately', async () => {
  for (const transient of [true, false]) {
    let calls = 0;
    const db = {
      rpc: () => ({
        abortSignal: async () =>
          ++calls === 1
            ? { data: false, error: transient ? { code: '08006' } : null }
            : { data: true, error: null },
      }),
    };
    assert.equal(
      await new SupabaseImportProgressRepository(db as unknown as SupabaseClient).renew('source', 'attempt'),
      transient,
    );
    assert.equal(calls, transient ? 2 : 1);
  }
});

it('releases unused reads and keeps the final product eligible for a retry', async () => {
  await withFindBudget(async () => {
    const ids = ['one', 'two', 'three', 'four', 'five'];
    planFindProducts(ids);
    for (const id of ids)
      await withProductBudget(id, true, async () => {
        assert.equal(hasPendingFindProducts(), id !== 'five');
        assert.ok(admitProductRequest('pages'));
        if (id === 'five') {
          assert.ok(admitProductRequest('pages'));
          assert.ok(!admitProductRequest('pages'));
        }
      });
  });
});
