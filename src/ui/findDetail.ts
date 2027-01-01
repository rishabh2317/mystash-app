import { placeCredit } from './placeCredit';
import type { FindScreenDetail, FindItem } from '@/src/services/findClient';
import type { ReviewProduct } from '@/src/services/shareReviewApi';
import type { PlaceStashItem } from '@/src/types/placeStash';
import { safeFindUrl } from './find';

/** Only use a Stash destination tied to this source or the same canonical place. */
export function findPlaceDestination(items: PlaceStashItem[], importId: string, sourcePlaceId: string, placeId?: string | null): {url:string;id:string;kind:PlaceStashItem['kind']} | null {
  const item=items.find(place=>place.sources?.some(source=>source.userImportId===importId && source.contentSourcePlaceId===sourcePlaceId) || Boolean(placeId && place.kind==='resolved' && place.id===placeId));
  const url=safeFindUrl(item?.destination.url);
  return item && url ? {url,id:item.id,kind:item.kind} : null;
}
export type FindDetailStatusTone = 'queued' | 'working' | 'warning' | 'error' | 'success' | 'empty';
export function findDetailStatus(item: FindItem & Partial<Pick<FindScreenDetail, 'products'>>): {label:string;message:string;icon:'checkmark-circle-outline'|'sparkles-outline'|'alert-circle-outline';tone:FindDetailStatusTone} {
  const o=item.outcome, hasResults=o.foundProducts+o.foundPlaces+o.savedProducts+(o.discoveryProducts??0)>0, saved=o.savedProducts+o.savedPlaces>0;
  if(o.delayed) return {label:'This one’s taking a little longer',message:'Your Find is still being worked on.',icon:'sparkles-outline',tone:'warning'};
  if(o.extractionActive) return hasResults ? {label:'Look what we’ve spotted!',message:'Your first finds are here. We’re still looking for more.',icon:'sparkles-outline',tone:'working'} : {label:'Let’s see what we can find…',message:'We’re looking for products and places that caught your eye.',icon:'sparkles-outline',tone:'working'};
  if(o.stashSync==='failed') return {label:'We hit a snag',message:'Your results are here, but saving needs another try.',icon:'alert-circle-outline',tone:'error'};
  if(o.category==='processing' && o.stashSync==='pending' && o.result!=='pending') return {label:'Getting your finds ready',message:'Finishing this Find. You can view the results below.',icon:'sparkles-outline',tone:'working'};
  if(o.category==='completed' && item.products?.some(product=>product.listingActions?.length)) {
    return {label:'Your finds are ready',message:saved?'Your saved finds are in My Stash.':'Open a store below to see its listing.',icon:'checkmark-circle-outline',tone:'success'};
  }
  if(o.result==='partial' && o.category==='completed') return {label:'Your finds are ready',message:saved?'Available results are saved. An optional check could not finish.':'Search options are ready. The exact item could not be confirmed.',icon:'checkmark-circle-outline',tone:'success'};
  if(o.result==='partial') return {label:'Some finds are here',message:'Available results remain below. Saving needs attention.',icon:'alert-circle-outline',tone:'warning'};
  if(o.result==='failed'||o.stashSync==='unavailable') return {label:'We hit a snag',message:'We couldn’t finish this Find. Any available results remain below.',icon:'alert-circle-outline',tone:'error'};
  if(o.result==='pending'&&!hasResults) return {label:'We’ve got your Find!',message:'It’s safely queued and ready for its turn.',icon:'sparkles-outline',tone:'queued'};
  if(o.stashSync==='pending') return {label:'Getting your finds ready',message:'Finishing this Find.',icon:'sparkles-outline',tone:'working'};
  if(o.result==='empty'||!hasResults) return {label:'Completed — Nothing found',message:'We couldn’t confidently identify a match this time.',icon:'sparkles-outline',tone:'empty'};
  if(!saved && (o.discoveryProducts??0)>0 && o.foundProducts+o.foundPlaces===0) return {label:'Search options are ready',message:'The exact item could not be confirmed. Explore the available searches below.',icon:'checkmark-circle-outline',tone:'success'};
  return {label:'Look what we found!',message:saved?'Your saved finds are ready in My Stash.':'Your discoveries are shown below.',icon:'checkmark-circle-outline',tone:'success'};
}
export function canRetryFindSaving(item: FindItem): boolean { return item.outcome.stashSync === 'failed' && item.outcome.canRetrySaving; }
export type FindDetailRow = { similarImage?:string; listingActions?:import('../../backend/src/user-import/find/contract').FindProduct['listingActions']; key: string; title: string; subtitle: string; image: string | null; saved?: boolean; removed?: boolean;
  matchLabel?: 'Product description' | 'Exact match' | 'Possible match' | 'Similar styles';
  placeId?:string|null;
  placeSearch?: {url:string;label:string};
  photoLeadId?:string|null;
  catalogProductId?: string | null;
  openProductId?: string | null; membership?: { kind: 'products' | 'places' | 'suggestion' | 'finding'; id: string; identity?: string; candidate?: string };
  discovery?: import('../../backend/src/shopping/discoveryContract').DiscoveryDestination | null;
  candidate?: { sourceId: string; key: string } };
export function findDetailRows(detail: FindScreenDetail, options: ReviewProduct[] = []): FindDetailRow[] {
  const rows: FindDetailRow[] = [], identities = new Set<string>();
  // Stable partition before deduplication so a confirmed match wins a shared identity.
  const exact = (product: FindScreenDetail['products'][number]) => Boolean(product.identityKey) && product.matchKind === 'exact';
  const ordered = [...detail.products.filter(exact), ...detail.products.filter(product => !exact(product))];
  // Choose a single source per canonical identity for display only. Listing
  // actions stay on their owning source. Distinct instances remain independent.
  const preferred = new Map<string, typeof ordered[number]>();
  const rank = (p: typeof ordered[number]) =>
    Number(exact(p)) * 8 + Number(!!p.listingActions?.length) * 4 + Number(!!p.imageUrl);
  for (const p of ordered) {
    if (!p.identityKey || p.distinctInstance) continue;
    const old = preferred.get(p.identityKey);
    if (!old || rank(p) > rank(old)) preferred.set(p.identityKey, p);
  }
  const shown = new Set<string>();
  for (const source of ordered) {
    const key = source.distinctInstance ? null : source.identityKey;
    if (key && shown.has(key)) continue;
    if (key) shown.add(key);
    const product = key ? preferred.get(key)! : source;
    if (product.identityKey) identities.add(product.identityKey);
    const hasListings = Boolean(product.listingActions?.length);
    rows.push({similarImage:product.similarImage,listingActions:product.listingActions, discovery: product.identityKey || hasListings ? null : product.discovery, key: `product:${product.id}`, title: product.title, image: product.imageUrl,
      matchLabel: hasListings ? undefined : product.identityKey ? 'Exact match' : product.discovery ? 'Product description' : product.matchKind === 'possible' ? 'Possible match' : undefined,
      subtitle: hasListings ? (product.identityKey ? 'Exact match' : 'Possible match') : product.offersPending ? 'Checking merchant listings…' : product.discovery && !product.identityKey ? (['retailer_search','google_search'].includes(product.discovery.kind)?'Exact item not confirmed':'Brand identified · Exact item not confirmed') : product.identityKey ? product.saved ? 'In My Stash' : product.removed ? 'Removed from My Stash' : 'Automatic saving is pending' : product.matchKind === 'possible' ? 'Exact style not confirmed. Not automatically saved.' : product.matchKind === 'similar' ? 'No exact match. Similar options may be available.' : 'Not identified confidently',
      saved: !product.identityKey ? product.privateSaved : product.saved, removed: product.removed, catalogProductId: product.identityKey && product.matchKind === 'exact' ? product.catalogProductId : null, openProductId: product.identityKey ? product.catalogProductId ?? product.discoveredProductId : null,
      ...((product.privateFinding || (!product.identityKey && product.privateSaved)) ? {membership:{kind:'finding' as const,id:product.id}} : product.identityKey ? { membership: { kind: 'products' as const, id: product.id, identity: product.identityKey } } : {}) });
  }
  for (const selected of detail.savedSuggestions) {
    if (identities.has(selected.identityKey)) continue; identities.add(selected.identityKey);
    rows.push({ key: `selected:${selected.sourceProductId}:${selected.candidateKey}`, title: selected.title, image: selected.imageUrl,
      subtitle: `Similar product · ${selected.saved ? 'In My Stash' : selected.removed ? 'Removed from My Stash' : 'Saving needs attention'}`,
      saved: selected.saved, removed: selected.removed, catalogProductId: selected.identityKey.startsWith('c:') ? selected.identityKey.slice(2) : null, openProductId: selected.identityKey.slice(2),
      ...({ membership: { kind: 'suggestion' as const, id: selected.sourceProductId, identity: selected.identityKey, candidate: selected.candidateKey } }) });
  }
  for (const place of detail.places) rows.push({ key: `place:${place.id}`, title: place.name, image: null,placeId:place.resolution==='resolved'?place.placeId:null,photoLeadId:place.resolution==='resolved'?null:place.id,
    placeSearch: place.placeId && place.mapsUrl ? {label:'Open Maps',url:place.mapsUrl} : place.locality || place.city
      ? {label:'Search Maps',url:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([place.name,place.locality,place.city].filter(Boolean).join(', '))}
      : {label:'Search Google',url:'https://www.google.com/search?q='+encodeURIComponent(place.name)},
    subtitle: [place.resolution === 'resolved' ? placeCredit(place.provider)?.label ?? 'Place identified' : 'Unverified place', [place.locality,place.city].filter(Boolean).join(', '), place.saved ? 'In My Stash' : place.removed ? 'Removed from My Stash' : 'Automatic saving is pending'].filter(Boolean).join(' · '),
    saved: place.saved, removed: place.removed, ...({ membership: { kind: 'places' as const, id: place.id } }) });
  for (const product of options) for (const candidate of product.assessment?.suggestions ?? []) {
    if (product.reviews.some(review => review.candidate_key === candidate.key && ['accepted','dismissed'].includes(review.state))) continue;
    rows.push({ key: `option:${product.sourceProductId}:${candidate.key}`, title: candidate.title, image: candidate.image,
      matchLabel: candidate.kind === 'possible' ? 'Possible match' : candidate.kind === 'similar_styles' ? 'Similar styles' : undefined,
      subtitle: candidate.kind === 'possible' ? 'Exact style not confirmed · Save if useful' : candidate.kind === 'similar_styles' ? 'Alternative, not confirmed in this video' : 'Similar product · Save only if it’s useful to you', candidate: { sourceId: product.sourceProductId, key: candidate.key } });
  }
  const target=detail.noteTarget;
  if(target) {
    const at=rows.findIndex(row=>row.key===`product:${target}` || row.key===`place:${target}`);
    if(at>=0) {
      const [best]=rows.splice(at,1);
      rows.unshift({...best,subtitle:['Closest to your note',best.subtitle].filter(Boolean).join(' · ')});
    }
  }
  return rows;
}

/** Suggestions are never included in authoritative confirmed/saved outcome counts. */
export function findSuggestionCounts(detail: FindScreenDetail, options: ReviewProduct[]) {
  // Legacy outcome.foundProducts also includes explicitly accepted suggestions.
  // Detail contains the complete source product projection, not a paginated slice.
  const confirmed = new Set(detail.products.filter(p => p.identityKey && p.matchKind === 'exact').map(p => p.identityKey));
  return { confirmed: confirmed.size,
    selected: new Set(detail.savedSuggestions.filter(p => !confirmed.has(p.identityKey)).map(p => p.identityKey)).size,
    possible: detail.products.filter(p => !p.identityKey && p.matchKind === 'possible').length,
    styles: new Set(options.flatMap(p => (p.assessment?.suggestions ?? []).filter(s => s.kind === 'similar_styles' &&
      !p.reviews.some(r => r.candidate_key === s.key && ['accepted','dismissed'].includes(r.state))).map(s => s.key))).size };
}
