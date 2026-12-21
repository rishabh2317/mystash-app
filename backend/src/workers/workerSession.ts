import { Client, type ClientConfig } from 'pg';
import type { Socket } from 'node:net';
import { trackOutbound } from '../diagnostics/outbound';
import { logger } from '../logger';

// A session connection is required: transaction poolers cannot retain LISTEN.
// Parse only the fields we need so URI options cannot override TLS verification.
export function sessionConfig(uri: string): ClientConfig {
  const url = new URL(uri);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || !url.password ||
      !url.hostname || url.port === '6543' || !url.pathname.slice(1)) throw new Error('Invalid worker session');
  return {host:url.hostname, port:Number(url.port || 5432), user:decodeURIComponent(url.username),
    password:decodeURIComponent(url.password), database:decodeURIComponent(url.pathname.slice(1)),
    ssl:{rejectUnauthorized:true, ...(process.env.WORKER_DB_CA ? {ca:process.env.WORKER_DB_CA} : {})}};
}

export function connectWorkerSession(config: ClientConfig, notify: (name:string)=>void) {
  let closed = false;
  let current: Client | undefined;
  let ready = false;
  let backoff = 1000;
  let timer: NodeJS.Timeout | undefined;
  function lost(client:Client) {
    if (client !== current) return;
    ready = false;
    current = undefined;
    void client.end().catch(()=>{});
    if (!closed) {
      if (backoff === 1000) logger.warn('workers.session.rest_fallback');
      timer = setTimeout(connect,backoff);
      backoff = Math.min(60_000,backoff*2);
    }
  }
  async function connect() {
    if (closed) return;
    const client = current = new Client({...config, application_name:'mystash_wake',
      connectionTimeoutMillis:4000, query_timeout:850, keepAlive:true});
    client.on('error',()=>lost(client));
    client.on('end',()=>lost(client));
    client.on('notification', msg=>{
      if (current === client && ready && msg.channel === 'mystash_due' && msg.payload) notify(msg.payload);
    });
    try {
      await client.connect();
      trackOutbound(client.connection.stream as Socket,'postgres.monitor');
      await client.query('LISTEN mystash_due');
      // Inspect the durable state after LISTEN commits, including on reconnect.
      const snapshot = await client.query('SELECT public.worker_due_hints() AS hints');
      if (current !== client) return;
      ready = true;
      backoff = 1000;
      logger.info('workers.session.ready');
      for (const [name, due] of Object.entries(snapshot.rows[0].hints)) {
        if (due === true) notify(name);
      }
    } catch { lost(client); }
  }
  void connect();
  return {
    async hints() {
      const client = current;
      if (!ready || !client) return undefined;
      try {
        const result = await client.query('SELECT public.worker_due_hints() AS hints');
        return result.rows[0]?.hints;
      } catch {
        lost(client);
        return undefined;
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      if (current) lost(current);
    },
  };
}
