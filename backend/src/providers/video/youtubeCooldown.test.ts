import assert from 'node:assert/strict';
import {it} from 'node:test';
import {retryAfterMs} from './youtubeCooldown';

it('honors both HTTP Retry-After forms and discards malformed values',()=>{
  const now=Date.parse('Tue, 01 Dec 2026 12:00:00 GMT');
  assert.equal(retryAfterMs(' 120 ',now),120000);
  assert.equal(retryAfterMs('Tue, 01 Dec 2026 12:03:00 GMT',now),180000);
  assert.equal(retryAfterMs('Tue, 01 Dec 2026 11:59:00 GMT',now),0);
  for(const value of ['-1','1 second','',undefined]) assert.equal(retryAfterMs(value,now),undefined);
});
