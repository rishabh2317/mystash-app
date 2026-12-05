import assert from 'node:assert/strict';
import { test } from 'node:test';
import { merchantProviders } from './merchantProviders';

test('counts unique providers across offers, aliases and regional stores', () => {
  const providers = merchantProviders(['https://www.amazon.in/a','Amazon','amazon.com','shop.bigbasket.com','flipkart.com','www.example.in/item']);
  assert.deepEqual(providers.map(p=>p.key), ['amazon','bigbasket','flipkart','example.in']);
  assert.equal(providers[3].artwork, undefined);
});
test('uses specific host mappings and ignores invalid or missing destinations', () => {
  assert.deepEqual(merchantProviders(['maps.google.com','https://www.google.com/maps/place/test','google.com',null,'javascript:alert(1)','not a domain','https://amazon.com@other.com','amazon.com.example.org']).map(p=>p.key),
    ['googlemaps','google','amazon.com.example.org']);
});
