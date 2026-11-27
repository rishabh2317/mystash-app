import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editPublication, reconcilePublicationDraft } from './publicationDraft';

const product = { membershipId: 'product', itemId: 'item', published: false, version: 1 };
const place = { membershipId: 'place', itemId: 'venue', published: true, version: 4 };

test('drafts span both tabs, skip unresolved saves, and disappear on revert', () => {
  let draft = editPublication({}, 'products', product, true);
  draft = editPublication(draft, 'places', place, false);
  draft = editPublication(draft, 'places', { ...place, membershipId: 'unresolved', itemId: null }, true);
  assert.deepEqual(Object.keys(draft), ['product', 'place']);
  assert.deepEqual(Object.keys(editPublication(draft, 'products', product, false)), ['place']);
});

test('after a partial save, keep pending edits with the latest versions and discard replaced rows', () => {
  const draft = editPublication(editPublication({}, 'products', product, true), 'places', place, false);
  const settings = { publicId: 'stash', visibility: 'private' as const, version: 1,
    products: [{ ...product, published: true, version: 2 }], places: [{ ...place, version: 5 }] };
  assert.deepEqual(reconcilePublicationDraft(draft, settings), {
    place: { tab: 'places', membership: { ...place, version: 5 }, published: false },
  });
  assert.deepEqual(reconcilePublicationDraft(draft, { ...settings, places: [{ ...place, itemId: 'different' }] }), {});
});
