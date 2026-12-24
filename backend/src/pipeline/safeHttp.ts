import http from 'node:http';
import https from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { withMerchant } from './merchantConcurrency';
import { addResource } from '../finops/meter';
import dns from 'node:dns/promises';
import { isPubliclyRoutableAddress, isPubliclyRoutableHost } from '../user-import/domain/hostSafety';

export const SAFE_FETCH_TIMEOUT_MS = 18_000;
export const SAFE_FETCH_MAX_BYTES = 900_000;
export const SAFE_FETCH_MAX_REDIRECTS = 5;

export class SafeHttpError extends Error {
  constructor(
    message: string,
    readonly code: 'UNSUPPORTED_SCHEME' | 'PRIVATE_DESTINATION' | 'REDIRECT_LIMIT' | 'TIMEOUT' | 'DNS_FAILED',
  ) {
    super(message);
    this.name = 'SafeHttpError';
  }
}

export type AddressResolver = (hostname: string) => Promise<string[]>;

export type SafeFetchOptions = {
  creatorLink?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  headers?: Record<string, string>;
  resolver?: AddressResolver;
};

const DEFAULT_HEADERS = {
  Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
};

async function defaultResolver(hostname: string): Promise<string[]> {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => r.address);
}

function parseHttpUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new SafeHttpError('That link is not a valid URL', 'UNSUPPORTED_SCHEME');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SafeHttpError('Only http and https links can be fetched', 'UNSUPPORTED_SCHEME');
  }
  if (parsed.username || parsed.password) {
    throw new SafeHttpError('That link cannot be fetched', 'PRIVATE_DESTINATION');
  }
  return parsed;
}

export async function validateCreatorDestination(raw: string) {
  const parsed = parseHttpUrl(raw);
  if (parsed.port) throw new SafeHttpError('Unsupported port', 'PRIVATE_DESTINATION');
  await Promise.race([
    assertSafeDestination(parsed, defaultResolver),
    new Promise<never>((_, reject) =>
      AbortSignal.timeout(3000).addEventListener('abort', () => reject(new Error('DNS timeout')), {
        once: true,
      }),
    ),
  ]);
}

async function assertSafeDestination(parsed: URL, resolver: AddressResolver): Promise<void> {
  if (!isPubliclyRoutableHost(parsed.hostname)) {
    throw new SafeHttpError('That link cannot be fetched', 'PRIVATE_DESTINATION');
  }
  let addresses: string[];
  try {
    addresses = await resolver(parsed.hostname);
  } catch {
    throw new SafeHttpError('That link cannot be fetched', 'DNS_FAILED');
  }
  if (addresses.length === 0 || addresses.some((addr) => !isPubliclyRoutableAddress(addr))) {
    throw new SafeHttpError('That link cannot be fetched', 'PRIVATE_DESTINATION');
  }
}

/**
 * Fetch a user-controlled URL with SSRF controls: scheme, literal host, DNS, redirect
 * re-check, timeout, and response size. Redirects are followed manually so the final
 * hop is re-validated.
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? SAFE_FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? SAFE_FETCH_MAX_REDIRECTS;
  const resolver = options.resolver ?? defaultResolver;
  const headers = { ...DEFAULT_HEADERS, ...(options.headers ?? {}) };

  const deadline = options.creatorLink ? AbortSignal.timeout(Math.min(timeoutMs, 8500)) : null;
  let current = parseHttpUrl(rawUrl);
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let res: Response;
    if (deadline) {
      if (current.port || !isPubliclyRoutableHost(current.hostname))
        throw new SafeHttpError('That link cannot be fetched', 'PRIVATE_DESTINATION');
      res = await readHop(current, deadline, maxBytes);
    } else {
      await assertSafeDestination(current, resolver);

      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        addResource('page_requests');
        res = await fetch(current.href, {
          redirect: 'manual',
          signal: ac.signal,
          headers,
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (ac.signal.aborted || /abort/i.test(msg)) {
          throw new SafeHttpError('Timed out fetching that page', 'TIMEOUT');
        }
        throw e;
      } finally {
        clearTimeout(timer);
      }
    }
    if (res.status >= 300 && res.status < 400) {
      if (deadline) await res.body?.cancel();
      const location = res.headers.get('location');
      if (!location) return res;
      if (hop === maxRedirects) {
        throw new SafeHttpError('Too many redirects', 'REDIRECT_LIMIT');
      }
      current = parseHttpUrl(new URL(location, current).href);
      continue;
    }

    if (deadline) {
      Object.defineProperty(res, 'url', { value: current.href });
      return res;
    }
    const buf = await res.arrayBuffer();
    addResource('page_response_bytes', buf.byteLength);
    const slice = buf.byteLength > maxBytes ? buf.slice(0, maxBytes) : buf;
    return new Response(slice, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  }

  throw new SafeHttpError('Too many redirects', 'REDIRECT_LIMIT');
}

// Resolve once per hop and pin the checked address to the socket. Keep the original host for TLS.
async function fetchHop(url: URL, signal: AbortSignal) {
  signal.throwIfAborted();
  const addresses = await Promise.race([
    dns.lookup(url.hostname, { all: true, verbatim: false }),
    new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    ),
  ]);
  if (!addresses.length || addresses.some((a) => !isPubliclyRoutableAddress(a.address)))
    throw new SafeHttpError('That link cannot be fetched', 'PRIVATE_DESTINATION');
  const address = addresses[0]!;
  addResource('page_requests');
  const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    client
      .get(
        url,
        {
          signal,
          agent: false,
          family: address.family,
          lookup: (_host, _options, cb) => cb(null, address.address, address.family),
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            'User-Agent': 'MystashProductPreview/1.0',
            'Accept-Encoding': 'gzip, deflate, br',
          },
        },
        resolve,
      )
      .on('error', reject);
  });
  return response;
}
export function retrySeconds(value: string | undefined) {
  const seconds =
    value && /^\d+$/.test(value) ? Number(value) : (Date.parse(value ?? '') - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.min(86400, Math.ceil(seconds))) : 60;
}
async function readHop(url: URL, signal: AbortSignal, maxBytes: number): Promise<Response> {
  return withMerchant(url.hostname, signal, async (cool) => {
    let response = await fetchHop(url, signal);
    if ([502, 503, 504].includes(response.statusCode ?? 0) && !response.headers['retry-after']) {
      response.destroy();
      await wait(220 + Math.random() * 120, undefined, { signal });
      response = await fetchHop(url, signal);
    }
    const status = response.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
      response.destroy();
      return new Response(null, { status, headers: { location: response.headers.location } });
    }
    if (status !== 200 || !/html/i.test(response.headers['content-type'] ?? '')) {
      response.destroy();
      if ([403, 429, 503].includes(status)) await cool(status, retrySeconds(response.headers['retry-after']));
      return new Response(null, { status: status === 200 ? 415 : status });
    }
    const encoding = response.headers['content-encoding'];
    const decoder =
      encoding === 'gzip'
        ? createGunzip()
        : encoding === 'br'
          ? createBrotliDecompress()
          : encoding === 'deflate'
            ? createInflate()
            : null;
    const stream = decoder ?? response;
    const finished = decoder ? pipeline(response, decoder, { signal }).catch((e) => e) : null;
    const parts: Buffer[] = [];
    let left = maxBytes;
    for await (const chunk of stream) {
      parts.push(chunk.subarray(0, left));
      left -= chunk.length;
      if (left <= 0) {
        response.destroy();
        break;
      }
    }
    const error = await finished;
    if (error && left > 0) throw error;
    const bytes = Buffer.concat(parts);
    addResource('page_response_bytes', bytes.length);
    return new Response(new Uint8Array(bytes), { status });
  });
}
