import assert from 'node:assert/strict';
import { it } from 'node:test';
import { readRecentSearches, rememberSearch } from './recentSearches';

it('deduplicates queries, preserving the most recent spelling and order', () => {
  const history = ['Nike shoes', 'camera', 'nike   SHOES '].reduce<string[]>(rememberSearch, []);
  assert.deepEqual(history, ['nike SHOES', 'camera']);
  assert.deepEqual(readRecentSearches(JSON.stringify(history)), history);
});
it('bounds history and ignores pasted links, empty queries and corrupt storage', () => {
  const history = Array.from({length:12}, (_, i) => String(i)).reduce<string[]>(rememberSearch, []);
  assert.equal(history.length, 8);
  assert.equal(history[0], '11');
  for (const query of ['   ', 'https://example.org/private', 'x'.repeat(161)]) {
    assert.deepEqual(rememberSearch(history, query), history);
  }
  assert.deepEqual(readRecentSearches('broken'), []);
  assert.deepEqual(readRecentSearches('[null,5,"books","BOOKS"]'), ['books']);
});
