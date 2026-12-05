import type {FindItem} from './findClient';
/** Ephemeral receipt notifications; never persisted or shared between accounts. */
export type FindReceipt = { owner: string; id: string; sourceUrl?: string; sourceType?: 'image'; created: boolean };
const listeners = new Set<(receipt: FindReceipt) => void>();
export function notifyFindReceived(receipt: FindReceipt) {
  listeners.forEach(listener => listener(receipt));
}
export function subscribeFindReceived(listener: (receipt: FindReceipt) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function receivedFindItem(receipt: FindReceipt): FindItem {
  let sourceType: FindItem['sourceType'] = receipt.sourceType ?? 'web';
  if (receipt.sourceUrl) {
    try {
      const host = new URL(receipt.sourceUrl).hostname;
      if (/(^|\.)instagram\.com$/.test(host)) sourceType = 'instagram';
      else if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) sourceType = 'youtube';
    } catch { /* Shared text can include a caption. The first server read supplies the source. */ }
  }
  return { id: receipt.id, createdAt: new Date().toISOString(), sourceUrl: null, sourceType, title: sourceType === 'image' ? 'Image received' : 'Link received', thumbnailUrl: null, contentSourceId: null,
    intent: { kind: null, note: null, revision: 0 },
    outcome: { version: 1, category: 'processing', result: 'pending', products: 'running', places: 'running', foundProducts: 0, foundPlaces: 0, resolvedPlaces: 0, unverifiedPlaces: 0, savedProducts: 0, savedPlaces: 0, stashSync: 'pending', canRetryExtraction: false, canRetrySaving: false, extractionActive: true, delayed: false, finishedAt: null } };
}
