// Invoked exclusively by notificationsSqlScratch.sh on its throwaway Unix socket.
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectWorkerSession } from '../src/workers/workerSession';

async function run() {
  const host = process.env.PGHOST;
  assert.ok(host?.startsWith('/') && host.includes('mystash-ntf-pg.'));
  const config = {host,port:Number(process.env.PGPORT),database:'postgres',ssl:false};
  const db = new Client({...config,user:'postgres'});
  await db.connect();
  const signals:string[] = [];
  const session = connectWorkerSession({...config,user:'wake_reader'},name=>signals.push(name));
  try {
    await db.query('TRUNCATE create_dispatch, find_offer_decisions, notification_campaigns, notification_deliveries, notification_outbox CASCADE');
    async function waitFor(ok:()=>Promise<boolean>) {
      for(let i=0;i<300;i++) { if(await ok()) return; await sleep(15); }
      assert.fail('timeout waiting for listener');
    }
    await waitFor(async()=> (await session.hints())?.create===false);
    await db.query("BEGIN; INSERT INTO create_dispatch VALUES ('pending',now()); ROLLBACK");
    await db.query("INSERT INTO find_offer_decisions VALUES ('pending',now()+interval '10 minutes')");
    await db.query("INSERT INTO create_dispatch VALUES ('pending',now()),('pending',now())");
    await waitFor(async()=>signals.length>0);
    assert.deepEqual(signals,['create']);
    assert.equal((await session.hints()).create,true);
    await db.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='mystash_wake'");
    await waitFor(async()=>!(await session.hints()));
    await db.query("UPDATE find_offer_decisions SET due_at=now()");
    await waitFor(async()=> (await session.hints())?.offer===true);
    assert.ok(signals.includes('offer'));
    await db.query("INSERT INTO notification_campaigns(name,title,body,deep_link,audience,occurred_at) VALUES('a','a','a','/a','all_active',now())");
    await waitFor(async()=>signals.includes('campaign'));
    await db.query('TRUNCATE create_dispatch, find_offer_decisions, notification_campaigns');
    console.log('Worker signals: rollback, future deadlines, commit, reconnect, catch-up passed');
  } finally {session.close();await db.end();}
}
void run();
