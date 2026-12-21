import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createMeter } from './outbound';

test('egress counters record only allowlisted aggregates and tolerate malformed telemetry', () => {
  const origin='https://example.supabase.co';
  const meter=createMeter(origin);
  const headers='Authorization: secret\r\n';
  for (const path of ['/rest/v1/rpc/worker_due_hints?private=1','/functions/v1/find-youtube-visual',
    '/storage/v1/object/privateID','/rest/v1/rpc/privateID']) {
    meter.sent({headers,request:{origin,path,contentLength:42}});
  }
  meter.sent({headers,request:{origin:'https://sensitive.example',path:'/private',body:{}}});
  meter.sent(null);
  const result=meter.drain();
  assert.equal(result['supabase.monitor'].bytes,headers.length+42);
  assert.equal(result['supabase.gemini'].requests,1);
  assert.equal(result['supabase.storage'].requests,1);
  assert.equal(result['supabase.other'].requests,1);
  assert.equal(result['http.other'].unknownBodies,1);
  assert.equal(result['http.unknown'].requests,1);
  assert.doesNotMatch(JSON.stringify(result),/secret|private|sensitive|example/);
  assert.deepEqual(meter.drain(),{});
});

test('socket counters use deltas across reporting windows and capture closed connections', () => {
  const m=createMeter();
  const socket=Object.assign(new EventEmitter(),{bytesWritten:15});
  m.track(socket,'redis');
  assert.equal(m.drain().redis.bytes,15);
  socket.bytesWritten=36;
  socket.emit('close');
  assert.equal(m.drain().redis.bytes,21);
  socket.bytesWritten=51;
  assert.deepEqual(m.drain(),{});
});
