import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { harness, USER, URL } from '../src/user-import/resultReporting.fixture';

async function main() {
  const [mode, finished, checkpoint] = process.argv.slice(2);
  const parked = () => new Promise<void>(() => {});
  const h = harness({
    products: true, places: true,
    productGate: mode === 'start' && finished === 'places' ? parked : undefined,
    placeGate: mode === 'start' && finished === 'products' ? parked : undefined,
    leaseClock: () => Date.now() + (mode === 'resume' ? 120_000 : 0),
  });
  // Persist only repository maps, including the lease. No processor or timers cross processes.
  const repos = [h.sources, h.imports, h.progress, h.places];
  if (mode === 'start') {
    const { record } = await h.service.submit(USER, { rawInput: URL });
    const processing = h.process(record, 0);
    for (let poll = 0; poll < 500; poll++) {
      const row = await h.progress.get(record.contentSourceId!);
      if (row?.evidenceComplete && row[finished as 'products' | 'places'] === 'complete') {
        const maps = repos.map(repo => Object.fromEntries(Object.entries(repo)
          .filter(([, value]) => value instanceof Map).map(([key, value]) => [key, [...value]])));
        writeFileSync(checkpoint, JSON.stringify({ record, maps }));
        process.send!('checkpoint');
        return processing;
      }
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('Checkpoint never reached');
  }
  const { record, maps } = JSON.parse(readFileSync(checkpoint, 'utf8'));
  repos.forEach((repo, index) => {
    for (const [key, entries] of Object.entries(maps[index])) {
      const target = Reflect.get(repo, key);
      assert.ok(target instanceof Map);
      for (const [id, value] of entries as Array<[string, unknown]>) target.set(id, value);
    }
  });
  await h.process(record, 0);
  const [result] = await h.service.listRecent(USER);
  assert.equal(result.productCount, 1);
  assert.equal(result.placeCount, 1);
  assert.equal(result.productStatus, 'complete');
  assert.equal(result.placeStatus, 'complete');
  const calls = h.calls();
  assert.equal(calls.productCalls, finished === 'products' ? 0 : 1);
  assert.equal(calls.searchCalls, finished === 'places' ? 0 : 1);
  if (finished === 'places') assert.equal(calls.extractionCalls, 0);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
