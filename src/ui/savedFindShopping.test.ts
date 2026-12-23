import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrivateFinding } from '../../backend/src/user-import/find/contract';
import { findDetailFixture } from './findTestFixtures';
import { savedFindShopping } from './savedFindShopping';

const detail = findDetailFixture();
const product = detail.products[1];
const saved: PrivateFinding = { id: product.id, importId: detail.id, title: product.title, brand: null, imageUrl: null, sourceType: 'private_finding', observation: null };
const listings = ['shop.example', 'store.example'].map(merchant => ({ merchant, id: merchant, country: 'IN', label: 'View listing', qualification: 'Check size at store' }));
const discovery = { kind: 'google_search' as const, url: 'https://www.google.com/search?q=jacket', query: 'jacket', label: 'Search Google', country: 'IN' };

test('uses the selected product’s individual listings even when a discovery search also exists', async () => {
  const result = await savedFindShopping(saved, {
    detail: async () => ({ ...detail, products: [detail.products[0], { ...product, identityKey: null, listingActions: listings, discovery }] }),
    findingShopping: async () => { throw Error('Unexpected fallback'); },
  });
  assert.deepEqual(result, { kind: 'listings', importId: detail.id, listings });
});

test('keeps discovery distinct from a merchant listing', async () => {
  const result = await savedFindShopping(saved, {
    detail: async () => ({ ...detail, products: [{ ...product, discovery }] }),
    findingShopping: async () => { throw Error('Unexpected fallback'); },
  });
  assert.deepEqual(result, { kind: 'search', label: discovery.label, url: discovery.url });
});

test('finds without accessible history still distinguish saved merchant links from Google searches', async () => {
  for (const [url, kind] of [['https://shop.example/item', 'store'], [discovery.url, 'search']]) {
    const result = await savedFindShopping(saved, { detail: async () => { throw Error('Hidden'); }, findingShopping: async () => ({ url, listings: [] }) });
    assert.equal(result.kind, kind);
  }
  await assert.rejects(savedFindShopping({ ...saved, importId: null }, { detail: async () => detail, findingShopping: async () => ({ url: 'javascript:alert(1)', listings: [] }) }));
});

test('uses only matching history for the source card without another request',async()=>{
  let reads=0;
  const sources:string[]=[];
  for(const current of [detail,{...detail,id:'other'}, {...detail,products:[]}]) {
    await savedFindShopping(saved,{
      detail:async()=>{reads++;return current;},
      findingShopping:async()=>({url:discovery.url,listings:[]}),
    },source=>sources.push(source.id));
  }
  assert.equal(reads,3);
  assert.deepEqual(sources,[detail.id]);
});
