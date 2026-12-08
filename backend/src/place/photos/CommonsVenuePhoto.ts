import { measured, localEvent } from '../../finops/meter';
import type { PlaceRecord } from '../domain/types';
import { readPlaceImageResource, type PlaceImageResource } from './contract';

type Venue = Pick<PlaceRecord, 'name'|'latitude'|'longitude'>;
const normalized = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

// Public canonical identity only. Unresolved names, private source URLs and notes never enter requests.
export class CommonsVenuePhoto {
  private readonly pending = new Map<string,Promise<PlaceImageResource|null>>();
  private cooldownUntil=0;
  constructor(private readonly transport: typeof fetch = fetch) {}

  async lookup(venue: Venue, width: number): Promise<PlaceImageResource|null> {
    if (!venue.name?.trim() || venue.latitude == null || venue.longitude == null ||
        !Number.isFinite(venue.latitude) || !Number.isFinite(venue.longitude) ||
        Math.abs(venue.latitude)>90 || Math.abs(venue.longitude)>180) return null;
    const key = JSON.stringify([venue.name,venue.latitude,venue.longitude,width]);
    const active = this.pending.get(key);
    if (active) {
      await localEvent('place_image_shared_lookup',{cache_hit:1});
      return active;
    }
    if (Date.now()<this.cooldownUntil || this.pending.size >= 3) return null;
    const pending = this.resolve(venue,width).finally(()=>this.pending.delete(key));
    this.pending.set(key,pending);
    return pending;
  }

  private async page(host:string, query:Record<string,string>, stage:string, signal:AbortSignal) {
    const url = new URL('/w/api.php',host);
    url.search = new URLSearchParams({action:'query',format:'json',formatversion:'2',...query}).toString();
    const response = await measured('wikimedia',stage,()=>this.transport(url,{signal,redirect:'error',
      headers:{'User-Agent':'MystashFind/1.0 (venue image discovery)'}}),
      r=>({status:r.status,units:{},complete:true,counters:{requests:1}}));
    if (response.status===429 || response.status===503) {
      const retry=Number(response.headers.get('retry-after'));
      this.cooldownUntil=Date.now()+Math.min(3600,Math.max(60,Number.isFinite(retry)?retry:60))*1000;
    }
    if (!response.ok) return null;
    const body = await response.json();
    return Array.isArray(body.query?.pages) && body.query.pages.length===1 ? body.query.pages[0] : null;
  }

  private async resolve(venue:Venue,width:number) {
    const signal = AbortSignal.timeout(2500);
    // A 50 m geosearch plus an exact article name constrains selection to this branch.
    const article = await this.page('https://en.wikipedia.org',{
      generator:'geosearch',ggscoord:venue.latitude+'|'+venue.longitude,ggsradius:'50',ggslimit:'1',
      prop:'pageimages',piprop:'name',pilicense:'free',
    },'place_image_candidate',signal);
    if (typeof article?.title!=='string' || normalized(article.title)!==normalized(venue.name) ||
        typeof article.pageimage!=='string' || !(' '+normalized(article.pageimage)+' ').includes(' '+normalized(venue.name)+' ')) return null;
    const file = await this.page('https://commons.wikimedia.org',{
      titles:'File:'+article.pageimage,prop:'imageinfo',iiprop:'url|size|extmetadata',iiurlwidth:String(width),
      iiextmetadatafilter:'Artist|LicenseUrl|Restrictions',
    },'place_image_rights',signal);
    const info = file?.imageinfo?.[0], meta = info?.extmetadata;
    if (!info || meta?.Restrictions?.value || typeof meta?.Artist?.value!=='string') return null;
    const author = meta.Artist.value.replace(/<[^>]*>/g,'').trim();
    if (!author || author.includes('&')) return null;
    return readPlaceImageResource({source:'wikimedia',uri:info.thumburl,width:info.thumbwidth,height:info.thumbheight,
      attribution:{sourceUrl:info.descriptionurl,licenseUrl:meta.LicenseUrl?.value,authors:[{name:author}]}});
  }
}
