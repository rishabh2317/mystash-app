import { it } from 'node:test';
import assert from 'node:assert/strict';
import { runningFindBuild, verifyFindBuild } from './release';

it('requires a matching API and every active worker on the configured Redis database', () => {
  const id = runningFindBuild();
  const name = 'name=bull:' + Buffer.from('queue').toString('base64');
  const worker = name + ':w:' + id + ' db=13';
  const check = (api: string, clients: string) => verifyFindBuild(id, api, clients, 'queue', 13);
  check(id, worker + '\n' + name + ':w:other db=0');
  for (const stale of [name, name + ':w:older'])
    assert.throws(() => check(id, worker + '\n' + stale + ' db=13'), /worker/);
  assert.throws(() => check('old', worker), /API/);
  assert.throws(() => check(id, ''), /worker/);
});
