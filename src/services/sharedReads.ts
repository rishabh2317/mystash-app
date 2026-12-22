// Coalesce only overlapping reads. Never retain a settled result across a
// visibility check. The caller must include the viewer and request in the key.
export function sharedReads(timeoutMs: number) {
  type Flight = { controller: AbortController; users: number; result: Promise<unknown> };
  const flights = new Map<string, Flight>();
  function clear() {
    for (const flight of flights.values()) flight.controller.abort();
    flights.clear();
  }
  async function run<T>(
    key: string,
    signal: AbortSignal,
    request: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (signal.aborted) throw Error('Cancelled');
    let flight = flights.get(key);
    if (!flight) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const result = request(controller.signal).finally(() => {
        clearTimeout(timer);
        if (flights.get(key)?.controller === controller) flights.delete(key);
      });
      flight = { controller, users: 0, result };
      flights.set(key, flight);
    }
    const shared = flight;
    shared.users++;
    const release = () => {
      if (--shared.users === 0 && flights.get(key) === shared) {
        flights.delete(key);
        shared.controller.abort();
      }
    };
    signal.addEventListener('abort', release);
    try {
      const result = await shared.result;
      if (signal.aborted || shared.controller.signal.aborted) throw Error('Cancelled');
      return result as T;
    } finally {
      signal.removeEventListener('abort', release);
      if (!signal.aborted) release();
    }
  }
  return { run, clear };
}
