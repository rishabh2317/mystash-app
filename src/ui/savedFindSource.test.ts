import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findHistoryMerge} from './find';
import {findFixture} from './findTestFixtures';
import {savedFindSource} from './savedFindSource';

test('saved results across pages retain product-only and place-only Finds and drop a removed last save', () => {
  const product = findFixture(1), place = findFixture(2), removed = findFixture(3);
  product.outcome.savedPlaces = 0;
  place.outcome.savedProducts = 0;
  const update = {...removed, outcome:{...removed.outcome, savedProducts:0, savedPlaces:0}};
  assert.deepEqual(findHistoryMerge([product,removed],[update,place],[],'saved'), [product,place]);
  assert.equal(savedFindSource(place).youtubeId, 'abcdefghijk');
  assert.equal(savedFindSource(place).savedPlaces,1);
});
