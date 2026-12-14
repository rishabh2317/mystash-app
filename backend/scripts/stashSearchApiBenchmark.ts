// Local synthetic owners only. Exercise the production route, repositories and card hydration.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { registerStashPageRoutes } from '../src/cart/stashPages';
import { createCartService } from '../src/cart/factory';

async function main() {
  const port = Number(process.argv[2]);
  assert.ok(Number.isInteger(port) && port > 1024 && port < 65536);
  const base = 'http://127.0.0.1:' + port;
  const db = createClient(base, 'local-benchmark', {global:{fetch:async (input, init) => {
    // PostgREST runs without the hosted Supabase API gateway in the scratch environment.
    const url = new URL(String(input));
    assert.equal(url.origin, base);
    url.pathname = url.pathname.replace(/^\/rest\/v1/, '');
    const headers = new Headers(init?.headers);
    headers.delete('authorization');
    const response = await fetch(url, {...init, headers});
    if (!response.ok) console.error('Fixture database error', url.pathname, await response.clone().text());
    return response;
  }}});
  const app = express();
  app.use(express.json());
  let owner = '';
  registerStashPageRoutes(app, db, createCartService(db), async () => owner, async () => {});
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const apiPort = address.port;
    for (const size of [100, 1000, 10000]) {
      owner = 'ab000000-0000-4000-8000-' + String(size).padStart(12, '0');
      for (const [tab, query] of [['products','product 42'],['places','venue 42'],['products','product'],['places','venue']]) {
        async function page(cursor: string | null) {
          const start = performance.now();
          const response = await fetch('http://127.0.0.1:' + apiPort + '/stash/search', {
            method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({tab,query,cursor}),
          });
          const data = await response.json();
          assert.equal(response.status, 200, JSON.stringify(data));
          assert.ok(data.items.length > 0);
          return {ms:performance.now()-start, next:data.nextCursor ?? data.cursor ?? null};
        }
        const warm = await page(null);
        const scopes = warm.next ? [null,warm.next] : [null];
        for (const cursor of scopes) {
          const samples:number[] = [];
          for (let batch=0;batch<5;batch++) {
            samples.push(...(await Promise.all(Array.from({length:10},()=>page(cursor)))).map(p=>p.ms));
          }
          samples.sort((a,b)=>a-b);
          console.log('API p95', size, tab, query.includes('42')?'selective':'broad', cursor?'continuation':'first',
            samples[Math.ceil(samples.length*.95)-1].toFixed(1),'ms, 10 clients');
        }
      }
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
void main().catch(error=>{ console.error(error); process.exitCode=1; });
