import { channel } from 'node:diagnostics_channel';
import { currentOperation } from '../finops/meter';
import { logger } from '../logger';

// Only fixed labels may escape this module. Never retain a URL, token, header,
// notification payload, query string or customer identifier.
const operations: Record<string, string> = {
  worker_due_hints:'monitor', create_dispatch_due:'create', create_dispatch_expired:'create',
  notification_health_snapshot:'inbox.health', notification_claim_outbox:'inbox.claim',
  notification_campaigns:'campaign', notification_claim_push_deliveries:'push.claim',
  notification_claim_receipts:'push.receipts', find_claim_offer_retry:'offer.retry',
  notification_enqueue_event:'inbox.enqueue', notification_materialize:'inbox.materialize',
};

type Counter = { requests: number; bytes: number; unknownBodies: number };
type Target = 'postgres.monitor' | 'redis';
type Stream = { readonly bytesWritten: number; once(event: 'close', callback: () => void): unknown };
let active: ReturnType<typeof createMeter> | undefined;

export function createMeter(supabaseUrl?: string) {
  let origin: string | undefined;
  try { if (supabaseUrl) origin = new URL(supabaseUrl).origin; } catch { /* unclassified */ }
  const totals = new Map<string,Counter>();
  const sockets = new Set<() => void>();
  function count(label: string, bytes: number, request = true, unknown = false) {
    const c = totals.get(label) ?? {requests:0, bytes:0, unknownBodies:0};
    c.requests += Number(request);
    c.bytes += bytes;
    c.unknownBodies += Number(unknown);
    totals.set(label,c);
  }

  function classify(url: URL, path: string) {
    if (url.origin === origin) {
      if (path.split('?',1)[0] === '/functions/v1/find-youtube-visual') return 'supabase.gemini';
      if (path.startsWith('/storage/')) return 'supabase.storage';
      if (path.startsWith('/auth/')) return 'supabase.auth';
      const op = /^\/rest\/v1\/(?:rpc\/)?([a-z_]+)(?:\?|$)/.exec(path)?.[1];
      return 'supabase.' + (op && Object.hasOwn(operations,op) ? operations[op] : 'other');
    }
    switch (url.hostname) {
      case 'generativelanguage.googleapis.com': return 'gemini';
      case 'api.openai.com': return 'openai';
      case 'google.serper.dev': return 'serper';
      case 'exp.host': return 'expo';
      case 'www.googleapis.com': return 'google';
      default: return 'http.other';
    }
  }

  function sent(message: unknown) {
    // Diagnostics subscribers must never throw into the HTTP transport.
    try {
      const {headers,request} = message as {headers:string;request:{origin:string;path:string;contentLength?:number;body?:unknown}};
      const length = request.contentLength;
      const known = typeof length === 'number' && length >= 0;
      const kind = currentOperation()?.kind;
      const prefix = kind && ['find','create','presentation','background'].includes(kind) ? kind+'.' : '';
      count(prefix+classify(new URL(request.origin),request.path), Buffer.byteLength(headers,'latin1') + (known ? length : 0),
        true, !known && request.body != null);
    } catch { count('http.unknown',0,true,true); }
  }

  function track(stream: Stream, label: Target) {
    let last = 0;
    function sample() {
      const n = stream.bytesWritten;
      if (Number.isFinite(n) && n > last) { count(label,n-last,false); last = n; }
    }
    sockets.add(sample);
    stream.once('close', () => { sample(); sockets.delete(sample); });
  }
  function drain() {
    for (const sample of sockets) sample();
    const result = Object.fromEntries(totals);
    totals.clear();
    return result;
  }
  return {sent,track,drain};
}

export function trackOutbound(stream: Stream, label: Target) {
  active?.track(stream,label);
}

// Shared contract imports also type-check this module with React Native's numeric timers.
function unrefInterval(timer: NodeJS.Timeout | number) {
  if (typeof timer !== 'number') timer.unref();
}

export function startOutboundMeter() {
  const meter = active = createMeter(process.env.SUPABASE_URL);
  const headers = channel('undici:client:sendHeaders');
  headers.subscribe(meter.sent);
  let since = Date.now();
  function report() {
    const now = Date.now();
    const destinations = meter.drain();
    logger.info({windowMs:now-since, destinations},'render.outbound');
    since = now;
    return destinations;
  }
  const timer = setInterval(report,300_000);
  unrefInterval(timer);
  return () => {
    clearInterval(timer);
    headers.unsubscribe(meter.sent);
    active = undefined;
    return report();
  };
}
