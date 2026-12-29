import {normalizedPlaceCategory,type PlaceCategoryKey} from './presentationCategories';
import { isGeographyOnly } from './placeClassification';
import { placePresentationGroups } from './placePresentationGroups';
import type { PlaceUnresolvedReason } from './domain/types';
import {
  placeLocationLabel,
  resolveLeadSearchDestination,
  resolvePlaceDestination,
  type PlaceSearchDestination,
} from './placeDestination';
import {
  pickPlaceListImage,
  type PlaceListImage,
} from './placeListImage';
import type { FacetCard, PlaceRepository, PlaceStashSnapshot } from './PlaceRepository';

const regionalSource=(provider:string)=>provider==='osm'||provider==='overture'?{provider}:{};

export type PlaceUncertainty = 'insufficient_detail' | 'ambiguous' | 'unconfirmed';

type PlaceListAttribution = {
  imageAttribution?: import('../user-import/media/attribution').ImageAttribution;
  sourceVideo?: { url: string; thumbnailUrl: string | null } | null;
  sourceVideos?: { url: string; thumbnailUrl: string | null }[];
  presentationGroupId?: string;
  extractedCategory?: string | null;
  categorySource?: 'resolved' | 'extracted';
  saveId: string;
  resolutionStatus: 'resolved' | 'unverified';
  sources: { contentSourceId: string; userImportId: string; contentSourcePlaceId: string; addedAt: string;
    sourceVideo?: { url: string; thumbnailUrl: string | null } | null }[];
};
export type PlaceListItem = PlaceListAttribution & (
  | {
      kind: 'resolved';
      name: string;
      category: string | null;
      addedAt: string;
      source: { contentSourceId: string; userImportId: string } | null;
      placeId: string;
      provider?:string;
      localityLabel: string | null;
      destination: PlaceSearchDestination;
      formattedAddress: string | null;
      latitude: number | null;
      longitude: number | null;
      image: PlaceListImage | null;
    }
  | {
      kind: 'unresolved';
      name: string;
      category: string | null;
      addedAt: string;
      source: { contentSourceId: string; userImportId: string } | null;
      leadId: string;
      locationContext: string | null;
      uncertainty: PlaceUncertainty;
      destination: PlaceSearchDestination;
      image: PlaceListImage | null;
    });

export type PlaceListView = {
  items: PlaceListItem[];
  itemCount: number;
  displayItemCount?: number;
  nextCursor?: string | null;
  publications?: import('../public-stash/contracts').Publication[];
  facets?:{key:string;title:string;count:number}[];
};

export type PlacePageOptions = { limit: number; cursor?: string; facets?:boolean;window?:boolean;summary?:boolean;category?:PlaceCategoryKey };
export class PlacePageError extends Error {}
export class PlacePageChanged extends PlacePageError {}

export function uncertaintyForReason(reason: PlaceUnresolvedReason | null): PlaceUncertainty {
  if (reason === 'name_not_distinctive') return 'insufficient_detail';
  if (reason === 'ambiguous') return 'ambiguous';
  return 'unconfirmed';
}

function displayGroups(items:PlaceListItem[],useSourceLinks:boolean) {
  const canonicalByHypothesis=new Map<string,Set<string>>();
  if(useSourceLinks) for(const item of items) if(item.kind==='resolved') {
    for(const source of item.sources) {
      const ids=canonicalByHypothesis.get(source.contentSourcePlaceId)??new Set<string>();
      ids.add(item.placeId);canonicalByHypothesis.set(source.contentSourcePlaceId,ids);
    }
  }
  const groups=new Map<string,PlaceListItem[]>();
  for(const item of items) {
    let key=item.kind==='resolved'?`place:${item.placeId}`:`lead:${item.presentationGroupId??item.saveId}`;
    if(useSourceLinks && item.kind==='unresolved') {
      const matches=new Set(item.sources.flatMap(source=>[...canonicalByHypothesis.get(source.contentSourcePlaceId)??[]]));
      if(matches.size===1) key=`place:${[...matches][0]}`;
    }
    const rows=groups.get(key)??[];rows.push(item);groups.set(key,rows);
  }
  return groups;
}

type CardKey = { id: string; addedAt: string; saveId: string; members: string[] };
type PlaceIndex = {
  view: PlaceListView;
  categories: Map<PlaceCategoryKey, CardKey[]>;
  groups: Map<string, string>;
};

export class PlaceService {
  private readonly categorySummaries = new Map<string,{revision:string;view:PlaceListView;index?:PlaceIndex}>();
  private readonly pendingFacets = new Map<string, Promise<PlaceIndex>>();
  constructor(private readonly repository: PlaceRepository) {}

  async listForUser(userId: string, page?: PlacePageOptions, saveIds?:string[]): Promise<PlaceListView> {
    if (page && (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > 100)) throw new PlacePageError('Invalid Places page size');
    if(page?.window && !page.category && this.repository.readWindow) {
      let revision:string|undefined;
      let before:{id:string;stamp:string}|null=null;
      if(page.cursor) {
        try {
          const decoded=JSON.parse(Buffer.from(page.cursor,'base64url').toString());
          if(decoded.v!==3 || decoded.owner!==userId || typeof decoded.rev!=='string' || typeof decoded.id!=='string' ||
             !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(decoded.id) ||
             typeof decoded.stamp!=='string'||!Number.isFinite(Date.parse(decoded.stamp))) throw new Error();
          revision=decoded.rev;
          before={id:decoded.id,stamp:decoded.stamp};
        } catch {throw new PlacePageError('Places changed; refresh the list');}
      }
      const win=await this.repository.readWindow(userId,before,page.limit);
      if(revision!==undefined && revision!==win.revision) throw new PlacePageChanged('Places changed; refresh the list');
      const snapshot=await this.repository.loadStash(userId,win.members,false);
      const groups=placePresentationGroups(snapshot.saves,snapshot.hypotheses);
      const clusters=displayGroups(this.project(snapshot,groups),true);
      const rank=new Map(win.keys.map((id,i)=>[id,i]));
      const head=(a:PlaceListItem,b:PlaceListItem)=>b.addedAt.localeCompare(a.addedAt)||b.saveId.localeCompare(a.saveId);
      const selected=[...clusters.values()].map(rows=>rows.sort(head)).filter(rows=>rank.has(rows[0].saveId))
        .sort((a,b)=>rank.get(a[0].saveId)!-rank.get(b[0].saveId)!).flatMap(rows=>rows.map(row=>row.saveId));
      const detailed=await this.repository.loadStash(userId,selected);
      const hydrated=new Map(this.project(detailed,groups).map(row=>[row.saveId,row]));
      if(this.repository.readRevision && await this.repository.readRevision(userId)!==win.revision)
        throw new PlacePageChanged('Places changed; refresh the list');
      return {items:selected.flatMap(id=>hydrated.get(id)??[]),itemCount:selected.length,
        publications:detailed.saves.filter(s=>hydrated.has(s.id)).map(s=>({membershipId:s.id,itemId:s.placeId,published:!!s.published,version:s.publicationVersion??0})),
        nextCursor:win.next?Buffer.from(JSON.stringify({v:3,owner:userId,rev:win.revision,...win.next})).toString('base64url'):null};
    }
    const useFacets = Boolean(page?.facets || page?.category);
    const revision = useFacets && !saveIds && this.repository.readRevision
      ? await this.repository.readRevision(userId) : undefined;
    if (page && (page.summary || page.category) && revision !== undefined) {
      const cached = this.categorySummaries.get(userId);
      if (cached?.revision === revision) {
        if (page.summary) return cached.view;
        if (page.category && cached.index) return this.readCardPage(userId, page, revision,
          cached.index.categories.get(page.category) ?? [], cached.index.groups, cached.view);
      }
      // A process restart or local eviction can reuse another replica's work.
      // Unrecognized legacy cursors retain the original in-memory seek rules.
      let head:string|null=null, stamp:string|null=null;
      let canSeek=true;
      if (page.cursor && !page.summary) {
        try {
          const cursor=JSON.parse(Buffer.from(page.cursor,'base64url').toString('utf8'));
          canSeek=cursor?.v===2 && cursor.owner===userId && cursor.rev===revision &&
            cursor.category===page.category && typeof cursor.saveId==='string' && typeof cursor.addedAt==='string';
          if (canSeek) {head=cursor.saveId;stamp=cursor.addedAt;}
        } catch { canSeek=false; }
      }
      if (canSeek && this.repository.readFacetPage) {
        const stored=await this.repository.readFacetPage(userId,revision,page.category??null,head,stamp,page.limit);
        if (stored) {
          if (page.summary) return stored.view;
          const groups=new Map(stored.cards.flatMap(card=>Object.entries(card.groups??{})));
          return this.readCardPage(userId,{...page,cursor:undefined},revision,stored.cards,groups,stored.view);
        }
      }
      const key = JSON.stringify([userId,revision]);
      let pending = this.pendingFacets.get(key);
      if (!pending) {
        pending = this.buildFacetIndex(userId, revision).finally(() => this.pendingFacets.delete(key));
        this.pendingFacets.set(key, pending);
      }
      const index = await pending;
      if (page.summary) return index.view;
      if (page.category) return this.readCardPage(userId,page,revision,
        index.categories.get(page.category) ?? [],index.groups,index.view);
    }
    const snapshot = await this.repository.loadStash(userId,saveIds,!page);
    const groups = placePresentationGroups(snapshot.saves, snapshot.hypotheses);
    const items = this.project(snapshot,groups);
    if (!page) return {items,itemCount:items.length,displayItemCount:displayGroups(items,false).size};
    const {categories,allKeys,view} = this.indexCards(items,useFacets);
    if (page.summary) return view;
    return this.readCardPage(userId,page,revision,page.category ? categories.get(page.category) ?? [] : allKeys,groups,view);
  }

  private indexCards(items: PlaceListItem[], useFacets: boolean) {
    const grouped=displayGroups(items,useFacets);
    const cards = [...grouped.entries()];
    // The immutable membership timestamp and ID survive removal of a page anchor.
    const order = (a: PlaceListItem, b: {addedAt: string; saveId: string}) =>
      Date.parse(b.addedAt) - Date.parse(a.addedAt) || a.saveId.localeCompare(b.saveId);
    for (const [, group] of cards) group.sort(order);
    cards.sort((a,b) => order(a[1][0], b[1][0]));
    const facets=new Map<string,{key:string;title:string;count:number}>();
    const categories = new Map<PlaceCategoryKey, CardKey[]>();
    const allKeys: CardKey[] = [];
    for (const [id, rows] of cards) {
      const key = { id, addedAt: rows[0].addedAt, saveId: rows[0].saveId, members: rows.map(row => row.saveId) };
      allKeys.push(key);
      if (!useFacets) continue;
      const lead = rows.find(row => row.kind === 'resolved') ?? rows.reduce((prior,row) =>
        row.kind === 'unresolved' && prior.kind === 'unresolved'
          && (row.locationContext?.length ?? 0) > (prior.locationContext?.length ?? 0) ? row : prior);
      const category = normalizedPlaceCategory(lead.category);
      const facet = facets.get(category.key) ?? { ...category, count: 0 };
      facet.count++;
      facets.set(category.key, facet);
      const keys = categories.get(category.key) ?? [];
      keys.push(key);
      categories.set(category.key, keys);
    }
    const view = { items: [], itemCount: items.length, displayItemCount: cards.length,
      facets: [...facets.values()], nextCursor: null };
    return {categories,allKeys,view};
  }

  private async buildFacetIndex(userId:string, revision:string):Promise<PlaceIndex> {
    const snapshot = await this.repository.loadStash(userId,undefined,false);
    const groups = placePresentationGroups(snapshot.saves,snapshot.hypotheses);
    const items = this.project(snapshot,groups);
    const {categories,view} = this.indexCards(items,true);
    if (await this.repository.readRevision!(userId) !== revision)
      throw new PlacePageChanged('Places changed; refresh the list');
    if (this.repository.storeFacets) {
      const stored=Object.fromEntries([...categories].map(([category,cards])=>[category,cards.map(card=>{
        const mapping=card.members.flatMap(id=>groups.has(id)?[[id,groups.get(id)!]]:[]);
        return mapping.length ? {...card,groups:Object.fromEntries(mapping)} : card;
      })]));
      await this.repository.storeFacets(userId,revision,view,stored);
      if (await this.repository.readRevision!(userId)!==revision)
        throw new PlacePageChanged('Places changed; refresh the list');
    }
    this.categorySummaries.delete(userId);
    // Retain only ordered membership keys. Cap rows across all accounts,
    // while allowing a 10,000-save account to page without rebuilding its index.
    let retained = items.length;
    for (const entry of this.categorySummaries.values()) {
      if (entry.index) retained += entry.view.itemCount;
    }
    for (const entry of this.categorySummaries.values()) {
      if (retained <= 24_000 || items.length > 24_000) break;
      if (entry.index) { retained -= entry.view.itemCount; delete entry.index; }
    }
    this.categorySummaries.set(userId, { revision, view,
      index: items.length <= 24_000 ? { view, groups, categories } : undefined });
    if (this.categorySummaries.size > 256) this.categorySummaries.delete(this.categorySummaries.keys().next().value!);
    return {categories,groups,view};
  }

  async hydrateSearchCards(owner: string, revision: string, cards: FacetCard[]) {
    const groups = new Map(cards.flatMap(card => Object.entries(card.groups ?? {})));
    const itemCount = cards.reduce((sum, card) => sum + card.members.length, 0);
    return this.readCardPage(owner, {limit: cards.length, facets: true}, revision, cards, groups,
      {items: [], itemCount, displayItemCount: cards.length});
  }

  private async readCardPage(userId: string, page: PlacePageOptions, revision: string | undefined,
    cards: CardKey[], groups: Map<string,string>, view: PlaceListView): Promise<PlaceListView> {
    let start = 0;
    if (page.cursor) {
      let key;
      try { key = JSON.parse(Buffer.from(page.cursor, 'base64url').toString('utf8')); }
      catch { throw new PlacePageError('Invalid Places cursor'); }
      if (typeof key === 'string') {
        const index = cards.findIndex(card => card.id === key);
        if (index < 0) throw new PlacePageError('Places changed; refresh the list');
        start = index + 1;
      } else {
        if (!key || key.owner !== userId || (key.category??null)!==(page.category??null)) throw new PlacePageError('Places changed; refresh the list');
        if(revision!==undefined && key.rev!==revision) throw new PlacePageChanged('Places changed; refresh the list');
        if (key.v !== 2 || typeof key.saveId !== 'string' || !Number.isFinite(Date.parse(key.addedAt)))
          throw new PlacePageError('Invalid Places cursor');
        const index = cards.findIndex(card => (Date.parse(key.addedAt) - Date.parse(card.addedAt) || card.saveId.localeCompare(key.saveId)) > 0);
        start = index < 0 ? cards.length : index;
      }
    }
    const slice = cards.slice(start, start + page.limit);
    const last = slice.at(-1);
    const nextCursor = last && start + slice.length < cards.length
      ? Buffer.from(JSON.stringify({v: 2, owner: userId, category:page.category, rev:revision, addedAt: last.addedAt, saveId: last.saveId})).toString('base64url') : null;
    const ids=slice.flatMap(card => card.members);
    const selected=await this.repository.loadStash(userId,ids);
    const hydrated=new Map(this.project(selected,groups).map(row=>[row.saveId,row]));
    if(revision!==undefined && await this.repository.readRevision!(userId)!==revision)
      throw new PlacePageChanged('Places changed; refresh the list');
    return {items:ids.flatMap(id=>hydrated.get(id)??[]),itemCount:view.itemCount,displayItemCount:view.displayItemCount,...(page.facets?{facets:view.facets,publications:selected.saves.filter(s=>hydrated.has(s.id)).map(s=>({
      membershipId:s.id,itemId:s.placeId,published:!!s.published,version:s.publicationVersion??0
    }))}:{}),nextCursor};
  }
  private project(snapshot:PlaceStashSnapshot,groups:Map<string,string>):PlaceListItem[] {
    const { saves, media: mediaBySource } = snapshot;
    const hypotheses = new Map(snapshot.hypotheses.map(h => [h.id, h]));
    const places = new Map(snapshot.places.map(p => [p.id, p]));
    const sourceVideoFor = (id: string) => {
      const media = mediaBySource.get(id);
      return media?.sourceUrl ? { url: media.sourceUrl, thumbnailUrl: media.sourceThumbnailUrl ?? media.frameUrl } : null;
    };
    const items: PlaceListItem[] = [];
    const sourceRows = snapshot.sources;
    const sourcesBySave = new Map<string, PlaceListItem['sources']>();
    for (const row of sourceRows) {
      const list = sourcesBySave.get(row.saveId) ?? [];
      list.push({ contentSourceId: row.contentSourceId, userImportId: row.userImportId,
        contentSourcePlaceId: row.contentSourcePlaceId, addedAt: row.createdAt, sourceVideo: sourceVideoFor(row.contentSourceId) });
      sourcesBySave.set(row.saveId, list);
    }
    for (const save of saves) {
      if (save.saveOrigin === 'direct' && save.placeId) {
        const place = places.get(save.placeId);
        if (!place || isGeographyOnly(place)) continue;
        items.push({kind:'resolved',saveId:save.id,sources:[],resolutionStatus:'resolved',name:place.name,category:place.category,
          addedAt:save.createdAt,source:null,placeId:place.id,...regionalSource(place.provider),localityLabel:placeLocationLabel(place),destination:resolvePlaceDestination(place),
          formattedAddress:place.formattedAddress,latitude:place.latitude,longitude:place.longitude,image:null});
        continue;
      }
      if (!save.contentSourcePlaceId || !save.contentSourceId || !save.userImportId) continue;
      const hypothesis = hypotheses.get(save.contentSourcePlaceId);
      if (!hypothesis || hypothesis.retiredAt || isGeographyOnly(hypothesis)) continue;
      const source = {
        contentSourceId: save.contentSourceId,
        userImportId: save.userImportId,
      };
      const sources = sourcesBySave.get(save.id) ?? [];
      const sourceVideos = [...new Map([sourceVideoFor(save.contentSourceId), ...sources.map(s => s.sourceVideo)]
        .filter((video): video is { url: string; thumbnailUrl: string | null } => Boolean(video))
        .map(video => [video.url, video])).values()];
      // Prefer the primary source, then any existing authorized associated image.
      const sourceIds = [save.contentSourceId, ...sources.map(s => s.contentSourceId)];
      const image = sourceIds.map(id => {
        const media = mediaBySource.get(id);
        return pickPlaceListImage({ allowProvider: Boolean(save.placeId),
          sourceThumbnailUrl: media?.sourceThumbnailUrl, frameUrl: media?.frameUrl });
      }).find(Boolean) ?? null;
      const sourceVideo = sourceVideos[0] ?? null;
      const attribution = { sourceVideo, sourceVideos, saveId: save.id, sources, extractedCategory: hypothesis.category,
        ...(mediaBySource.get(save.contentSourceId)?.imageAttribution?{imageAttribution:mediaBySource.get(save.contentSourceId)!.imageAttribution}:{}),
        ...(groups.has(save.id) ? { presentationGroupId: groups.get(save.id) } : {}) };
      if (save.placeId) {
        const place = places.get(save.placeId);
        if (!place || isGeographyOnly(place)) continue;
        items.push({
          kind: 'resolved', ...attribution, resolutionStatus: 'resolved',
          name: place.name,
          category: place.category ?? hypothesis.category,
          categorySource: place.category ? 'resolved' : hypothesis.category ? 'extracted' : undefined,
          addedAt: save.createdAt,
          source,
          placeId: place.id, ...regionalSource(place.provider),
          localityLabel: placeLocationLabel(place),
          destination: resolvePlaceDestination({
            name: place.name,
            locality: place.locality,
            city: place.city,
            region: place.region,
            country: place.country,
          }),
          formattedAddress: place.formattedAddress,
          latitude: place.latitude,
          longitude: place.longitude,
          image,
        });
        continue;
      }
      items.push({
        kind: 'unresolved', ...attribution, resolutionStatus: 'unverified',
        name: hypothesis.extractedName,
        category: hypothesis.category,
        categorySource: hypothesis.category ? 'extracted' : undefined,
        addedAt: save.createdAt,
        source,
        leadId: save.id,
        locationContext: placeLocationLabel({
          locality: hypothesis.locality,
          city: hypothesis.city,
          region: hypothesis.region,
          country: hypothesis.country,
          mentionedAddress: hypothesis.mentionedAddress,
        }),
        uncertainty: uncertaintyForReason(hypothesis.unresolvedReason),
        destination: resolveLeadSearchDestination({
          name: hypothesis.extractedName,
          locality: hypothesis.locality,
          city: hypothesis.city,
          region: hypothesis.region,
          country: hypothesis.country,
          mentionedAddress: hypothesis.mentionedAddress,
        }),
        image,
      });
    }
    return items;
  }

}
