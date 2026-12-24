import test from 'node:test';
import assert from 'node:assert/strict';
import { shareWebLink } from './shareWebLink';

test('share exactly one canonical link and keep cancellation separate from fallback', async () => {
  const url = 'https://mystash.in/collection/11111111-1111-4111-8111-111111111111';
  const copied: string[] = [];
  const copy = async (value: string) => {
    copied.push(value);
  };
  const share = (fn?: (value: ShareData) => Promise<void>) => shareWebLink(url, 'Test', fn, copy);
  assert.equal(await share(async (data) => assert.deepEqual(data, { title: 'Test', url })), 'shared');
  assert.equal(
    await share(async () => {
      throw Object.assign(Error(), { name: 'AbortError' });
    }),
    'cancelled',
  );
  assert.deepEqual(copied, []);
  assert.equal(await share(), 'copied');
  assert.equal(
    await share(async () => {
      throw Error();
    }),
    'copied',
  );
  assert.deepEqual(copied, [url, url]);
  assert.equal(
    await shareWebLink(url, 'Test', undefined, async () => {
      throw Error();
    }),
    'manual',
  );
});
