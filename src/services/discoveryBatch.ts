import { supabase } from './supabase';
import { mapPublishedCollectionListItem } from '../mappers/collectionMapper';
import type { CreatorProductShelf } from '../ui/searchDiscoverUx';
import { subscribeFeedReload } from './feedRefresh';

import { sharedReads } from './sharedReads';
const flights = sharedReads(12000);
let unsupportedUntil = 0;
subscribeFeedReload((reason) => {
  if (reason !== 'visibility') return;
  flights.clear();
});

// Fall back only for servers without these routes. Never relax a viewer check
// or fan a timeout out into many requests.
export async function discoveryBatch<T>(
  owner: string | undefined,
  kind: 'summaries' | 'creators',
  payload: object,
  signal: AbortSignal,
): Promise<T | null> {
  if (signal.aborted) throw Error('Cancelled');

  const body = JSON.stringify(payload);
  const key = JSON.stringify([owner, kind, body]);
  return flights.run<T | null>(key, signal, async (requestSignal) => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user.id !== owner || requestSignal.aborted) throw Error('Session changed');
    if (Date.now() < unsupportedUntil) return null;
    const base = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL?.replace(/\/$/, '');
    const response = await fetch(base + '/discovery/' + kind, {
      method: 'POST',
      signal: requestSignal,
      body,
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Authorization: 'Bearer ' + session.access_token } : {}),
      },
    });
    if (response.status === 404) {
      unsupportedUntil = Date.now() + 60000;
      return null;
    }
    if (!response.ok) throw Error('Discovery unavailable');
    return response.json();
  });
}

export async function discoverySummaries(
  owner: string | undefined,
  ids: string[],
  shelves: string[],
  signal: AbortSignal,
) {
  const result = await discoveryBatch<{
    collections: Parameters<typeof mapPublishedCollectionListItem>[0][];
    shelves: (CreatorProductShelf & { collectionId: string })[];
  }>(owner, 'summaries', { ids, shelves }, signal);
  if (!result) return null;
  return { collections: result.collections.map(mapPublishedCollectionListItem), shelves: result.shelves };
}
