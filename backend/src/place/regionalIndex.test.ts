import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createIndex, RegionalIndex, type RegionalPlace } from './regionalIndex';
import { videoVersion } from '../stages/findVideoPolicy';
import { PlaceResolver } from './PlaceResolver';
import { InMemoryPlaceRepository } from './InMemoryPlaceRepository';
import { PlacePhotoService } from './photos/PlacePhotoService';
import type { ExtractedPlaceMention } from './parseReasonerPayload';

const stored: RegionalPlace = {
  provider: 'overture',
  providerPlaceId: 'v1',
  confidence: 0.98,
  name: 'Maven Kitchen',
  latitude: 12.95,
  longitude: 77.62,
  city: 'Bengaluru',
  locality: 'Ejipura',
  category: 'restaurant',
  formattedAddress: '163 Ejipura Main Rd',
};
const input: ExtractedPlaceMention = {
  name: "Maven's Kitchen",
  city: 'Bangalore',
  locality: 'Ejipura',
  category: 'restaurant',
  country: null,
  region: null,
  mentionedAddress: null,
  confidence: 0.9,
  sources: ['TRANSCRIPT'],
  evidence: {},
};
function fixture(...rows: RegionalPlace[]) {
  const db = new DatabaseSync(':memory:');
  const add = createIndex(db);
  for (const row of rows) add(row);
  return new RegionalIndex(db);
}
test('strong locality, number and category checks. Duplicate branches and saturated scans abstain', () => {
  const db = fixture(stored);
  assert.equal(db.lookup(input)?.place.providerPlaceId, 'v1');
  for (const diff of [
    { city: 'Delhi' },
    { locality: 'Central' },
    { locality: null },
    { city: null },
    { country: 'UK' },
    { category: 'hotel' },
    { mentionedAddress: '164 Ejipura Main Road' },
    { name: 'Maven Kitchen 2' },
  ])
    assert.equal(db.lookup({ ...input, ...diff }), null);
  db.close();
  for (const entries of [
    [{ ...stored, confidence: 0.3 }],
    [stored, { ...stored, provider: 'osm' as const }],
    Array.from({ length: 25 }, (_, i) => ({
      ...stored,
      providerPlaceId: String(i),
      locality: i ? 'elsewhere' : stored.locality,
    })),
  ]) {
    const index = fixture(...entries);
    assert.equal(index.lookup(input), null);
    index.close();
  }
});
test('bounded phonetic plus edit distance requires independent full street agreement', () => {
  const index = fixture(stored);
  const heard = { ...input, name: 'Mavin Kitchen' };
  assert.equal(index.lookup(heard), null);
  assert.ok(index.lookup({ ...heard, mentionedAddress: '163 Ejipura Main Road' })?.fuzzy);
  assert.equal(index.lookup({ ...heard, mentionedAddress: '163 Ejipura Side Road' }), null);
  index.close();
});
test('v2 saves the actual regional provider and shares a canonical identity, v1 and ambiguous input retain Google and leads', async () => {
  const db = fixture(stored);
  const repo = new InMemoryPlaceRepository();
  let calls = 0;
  const resolver = new PlaceResolver(
    repo,
    {
      name: 'google',
      search: async () => {
        calls++;
        return { ok: true, candidates: [] };
      },
    },
    500,
    (m) => db.lookup(m),
  );
  const run = (version: 'v1' | 'v2', id: string, mention = input) =>
    videoVersion.run(version, () =>
      resolver.resolveMentions({ contentSourceId: id, mentions: [mention], imports: [{ id, userId: 'u' }] }),
    );
  assert.equal((await run('v2', 'a')).resolved, 1);
  assert.equal((await run('v2', 'b')).resolved, 1);
  assert.equal(repo.places.size, 1);
  assert.ok(await repo.findPlaceByProviderId('overture', 'v1'));
  assert.equal(calls, 0);
  assert.equal((await run('v1', 'c')).resolved, 0);
  assert.equal((await run('v2', 'd', { ...input, locality: 'Koramangala' })).resolved, 0);
  assert.equal(calls, 2);
  assert.equal((await repo.listHypotheses('d'))[0].resolutionState, 'unresolved');
  db.close();
});
test('regional ids never enter the paid photo path', async () => {
  let requests = 0;
  for (const provider of ['osm', 'overture']) {
    const service = new PlacePhotoService(async () => ({ ...stored, provider }), {
      photo: async () => {
        requests++;
        return null;
      },
    });
    assert.deepEqual(await service.read('u', 'id', 640, undefined, true), { image: null });
    assert.deepEqual(await service.read('u', 'id', 640), { image: null });
  }
  assert.equal(requests, 0);
});
