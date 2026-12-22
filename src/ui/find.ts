import type { FindItem, FindDetail } from '@/src/services/findClient';
export type FindViewFilter = 'all' | 'processing' | 'completed' | 'attention' | 'saved';
export const FIND_ROUTES = { home: '/(tabs)/find', history: '/(tabs)/find/history', capture: '/(tabs)/find/capture', studio: '/(tabs)/create', profile: '/(tabs)/profile', signIn: '/auth/sign-in' } as const;
export const findDetailPath = (id: string) => `/find/${encodeURIComponent(id)}` as const;
export const FIND_COPY = { title: 'Your Finds', subtitle: 'Capture anything. Find what caught your eye.', recent: 'Recently Found',
  automatic: 'Find saves matched products, places, and products with store links to My Stash.', capture: 'Paste URL', unavailable: 'Not available yet' } as const;
export function findMatchesFilter(item: FindItem, filter: FindViewFilter) {
  if (filter === 'saved') return item.outcome.savedProducts + item.outcome.savedPlaces > 0;
  return filter === 'all' || item.outcome.category === filter;
}
export function findSourceLabel(source: FindItem['sourceType']) { return source==='image'?'Your image':source === 'instagram' ? 'Instagram Reel' : source === 'youtube' ? 'YouTube Short' : 'Shared link'; }
export function findResultLabel(item: FindItem) {
  const o = item.outcome, parts = [o.foundProducts ? `${o.foundProducts} product${o.foundProducts === 1 ? '' : 's'}` : '', o.foundPlaces ? `${o.foundPlaces} place${o.foundPlaces === 1 ? '' : 's'}` : '', o.discoveryProducts ? `${o.discoveryProducts} product suggestion${o.discoveryProducts===1?'':'s'}`:''].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} found` : o.extractionActive ? 'Finding products and places…' : o.result === 'empty' ? 'No products or places identified' : 'No identified results yet';
}
export function findStatus(item: FindItem): { label: string; message: string } {
  const o = item.outcome;
  if (o.delayed) return { label: 'Taking longer', message: 'This is taking longer than expected. You can leave and check back later.' };
  if (o.extractionActive) return { label: 'Processing', message: 'Finding products and places in the background. Available results appear below.' };
  if (o.stashSync === 'failed') return { label: 'Saving needs attention', message: 'Your results are here, but automatic saving needs another try.' };
  if (o.category==='processing' && o.stashSync==='pending' && o.result!=='pending') return {label:'Finishing your Find',message:'Available results appear below.'};
  if (o.result === 'partial' && o.category === 'completed') return { label: 'Completed', message: o.savedProducts+o.savedPlaces>0?'Available results are saved. An optional check could not finish.':'Search options are ready. The exact item could not be confirmed.' };
  if (o.result === 'partial') return {label:'Needs attention',message:'Some results are available. Finishing this Find needs attention.'};
  if (o.result === 'failed' || o.stashSync === 'unavailable') return { label: 'Needs Attention', message: 'We couldn’t finish this find. Any available results are still here.' };
  if (o.stashSync === 'pending') return { label: 'Finishing your Find', message: 'Available results appear below.' };
  if (!o.savedProducts && (o.discoveryProducts??0)>0 && o.foundProducts+o.foundPlaces===0 && o.stashSync==='complete') return {label:'Completed',message:'Search options are ready. Exact items are not confirmed.'};
  return { label: o.result === 'empty' ? 'Completed — Nothing found' : 'Completed', message: o.result === 'empty' ? 'We couldn’t identify products or places this time. The original link is still here.' : o.savedProducts+o.savedPlaces>0 ? 'Saved finds are in My Stash.' : 'Your results are ready to view.' };
}
export function safeFindUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try { const u = new URL(value); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
export function findProductTarget(detail: FindDetail, id: string) {
  const product = detail.products.find(p => p.id === id);
  return product?.catalogProductId ?? product?.discoveredProductId ?? null;
}
export function findIdentityProductId(identity: string) { return /^[cd]:[0-9a-f-]{36}$/i.test(identity) ? identity.slice(2) : null; }
export function findHistoryMerge(existing: FindItem[], incoming: FindItem[], unavailable: string[], filter: FindViewFilter) {
  const gone = new Set(unavailable);
  return [...new Map([...existing,...incoming].map(item => [item.id,item])).values()]
    .filter(item => !gone.has(item.id) && findMatchesFilter(item, filter))
    .sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}
