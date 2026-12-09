const { fork } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { it } = require('node:test');

for (const finished of ['products', 'places']) {
  it('recovers after SIGKILL with completed ' + finished, { timeout: 30000 }, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mystash-worker-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    function start(mode) {
      const child = fork(path.join(__dirname, 'findInterruptWorker.ts'),
        [mode, finished, path.join(dir, 'state.json')], { execArgv: ['--import', 'tsx'] });
      t.after(() => child.kill('SIGKILL'));
      return child;
    }
    const first = start('start');
    const exited = once(first, 'exit');
    const ready = await Promise.race([once(first, 'message'), exited]);
    assert.equal(ready[0], 'checkpoint');
    first.kill('SIGKILL');
    assert.deepEqual(await exited, [null, 'SIGKILL']);
    assert.deepEqual(await once(start('resume'), 'exit'), [0, null]);
  });
}
