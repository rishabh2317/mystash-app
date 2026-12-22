import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StoredVenuePhoto, venuePhotoIdentity } from '../place/photos/StoredVenuePhoto';
import { packWindow, validators } from './window';
import { PublicStashService } from './service';

test('stored photos use one authorized batch, preserve credits and exclude mismatches and Google', async (t) => {
  const old = process.env.FIND_OFFICIAL_PHOTO_HOSTS;
  process.env.FIND_OFFICIAL_PHOTO_HOSTS = 'venue.example';
  t.after(() => {
    if (old === undefined) delete process.env.FIND_OFFICIAL_PHOTO_HOSTS;
    else process.env.FIND_OFFICIAL_PHOTO_HOSTS = old;
  });
  const resource = {
    source: 'official',
    uri: 'https://venue.example/photo.jpg',
    height: 200,
    width: 200,
    attribution: {
      sourceUrl: 'https://venue.example/venue',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      authors: [{ name: 'Photo credit' }],
    },
  };
  const identity = venuePhotoIdentity({
    providerPlaceId: 'key',
    name: 'Venue',
    latitude: null,
    longitude: null,
  });
  const ids = ['valid', 'changed', 'google', 'missing'];
  let calls = 0;
  const db = {
    from(table: string) {
      assert.equal(table, 'places');
      return {
        select: () => ({
          in: (_column: string, selected: string[]) => {
            calls++;
            assert.deepEqual(selected, ids);
            return {
              abortSignal: async () => ({
                data: ids
                  .slice(0, 3)
                  .map((id) => ({
                    id,
                    name: 'Venue',
                    provider_place_id: 'key',
                    public_image_result: {
                      identity: id === 'changed' ? 'wrong' : identity,
                      resource: id === 'google' ? { ...resource, source: 'google_places' } : resource,
                    },
                  })),
              }),
            };
          },
        }),
      };
    },
  } as unknown as SupabaseClient;
  const photos = new StoredVenuePhoto(db);
  await photos.readPage([]);
  const result = await photos.readPage(ids);
  assert.equal(calls, 1);
  assert.equal(result.get('valid')?.attribution.authors[0].name, 'Photo credit');
  assert.equal(result.get('changed'), null);
  assert.equal(result.get('google'), null);
  assert.equal(result.has('missing'), false);
});

test('cursor reads skip counts, bound resume depth, and expose only projected fields', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const calls: Record<string, unknown>[] = [];
  const db = {
    rpc(name: string, args: Record<string, unknown>) {
      assert.equal(name, 'public_stash_window');
      calls.push(args);
      return {
        abortSignal: async () => ({
          data: {
            curator: { username: 'owner' },
            counts: args.p_counts ? { products: 21, places: 0 } : null,
            items: Array.from({ length: 21 }, (_, i) => ({
              id,
              title: 'item' + i,
              namespace: 'catalog',
              cursor_id: id,
              cursor_time: '2026-11-17T00:00:00Z',
              private_value: 'canary',
            })),
          },
        }),
      };
    },
  } as unknown as SupabaseClient;
  const service = new PublicStashService(db);
  const first = await service.window(id, {}, null, 20);
  assert.equal(calls[0].p_counts, true);
  const second = await service.window(id, { cursor: first.nextCursor }, null, 20);
  assert.equal(calls[1].p_counts, false);
  assert.equal(calls[1].p_limit, 21);
  const packet = packWindow(second, []);
  assert.ok(!('counts' in packet));
  assert.doesNotMatch(JSON.stringify(packet), /canary|cursor_id/);
  const tag = packet.slices[0].tag;
  assert.throws(() => validators(Array(11).fill(tag).join('.')));
  assert.equal(packWindow(second, [tag]).slices[0].items, undefined);
});
