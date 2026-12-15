import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingFreeTestWorkers } from './freeTestBudget';

const names = ['account-deletion', 'creator-library-sync', 'content-source-processing',
  'product-ai-review', 'product-resolve', 'ingest-pipeline'];
const workers = names.map(name => ({ name }));

test('the Render profile accepts every required worker and optional extra workers', () => {
  assert.deepEqual(missingFreeTestWorkers(workers), []);
  assert.deepEqual(missingFreeTestWorkers([...workers, { name: 'extra' }]), []);
});

test('neither a duplicate nor an extra worker can stand in for a required worker', () => {
  for (const name of names) {
    const remaining = workers.filter(worker => worker.name !== name);
    assert.deepEqual(missingFreeTestWorkers([...remaining, remaining[0], { name: 'extra' }]), [name]);
  }
});
