import { measured, localEvent } from '../../finops/meter';
import type { PlaceRecord } from '../domain/types';
import { readPlaceImageResource, type PlaceImageResource } from './contract';

type Venue = Pick<PlaceRecord, 'name'|'latitude'|'longitude'>;
type Article = {pageprops?:{wikibase_item?:string};title?:string;pageimage?:string;coordinates?:{lat:number;lon:number}[]};
const normalized = (s:string) => s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

function selectedFile(venue:Venue, pages:Article[]) {
  const name=normalized(venue.name);
  if (name.length < 4) return null;
  const files=new Set<string>();
  for (const page of pages) {
    if (typeof page?.title!=='string' || typeof page.pageimage!=='string' ||
        !/\.(?:jpe?g|png|webp)$/i.test(page.pageimage) || /[|#]/.test(page.pageimage)) continue;
    const title=normalized(page.title), file=' '+normalized(page.pageimage)+' ';
    if (!title || /\b(?:map|logo|flag|diagram|pictogram|locator|seal|coat of arms)\b/.test(file)) continue;
    const point=page.coordinates?.[0];
    const metres=point ? 111320*Math.hypot(point.lat-venue.latitude!,
      (point.lon-venue.longitude!)*Math.cos(venue.latitude!*Math.PI/180)) : Infinity;
    const contains=(label:string)=>file.includes(' '+label+' ');
    // Exact title plus corroborating filename or a distinctive token very close to the pin.
    // A shortened title needs independent confirmation in the filename.
    const shortened=name.replace(/^(?:basilica|church|cathedral|museum|temple|palace) of (?:the )?/,'');
    const distinctive=title.split(' ').some(t=>t.length>=5 && !/^(stadium|hotel|tower|temple|museum|church|palace|ground|beach|building|resort|school|garden|station|central|royal|grand)$/.test(t) && contains(t));
    const exact=title===name && (contains(name) || (metres<100 && distinctive));
    const alias=metres<100 && ((title===shortened && title.split(' ').length>=2 && contains(title)) ||
      (title.length>=4 && name.startsWith(title+' ') && contains(name)));
    if (exact || alias) files.add(page.pageimage);
  }
  return files.size===1 ? [...files][0] : null;
}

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
    if (Date.now()<this.cooldownUntil || this.pending.size >= 3) throw Error('venue_lookup_busy');
    const pending = this.resolve(venue,width).finally(()=>this.pending.delete(key));
    this.pending.set(key,pending);
    return pending;
  }

  private async request(host:string, query:Record<string,string>, stage:string, signal:AbortSignal) {
    const url = new URL('/w/api.php',host);
    url.search = new URLSearchParams({action:'query',format:'json',formatversion:'2',...query}).toString();
    const response = await measured('wikimedia',stage,()=>this.transport(url,{signal,redirect:'error',
      headers:{'User-Agent':'MystashFind/1.0 (https://mystash.in; venue image discovery)'}}),
      r=>({status:r.status,units:{},complete:true,counters:{requests:1}}));
    if (response.status===429 || response.status===503) {
      const retry=Number(response.headers.get('retry-after'));
      this.cooldownUntil=Date.now()+Math.min(3600,Math.max(60,Number.isFinite(retry)?retry:60))*1000;
    }
    if (!response.ok) throw Error('venue_metadata_unavailable');
    const body = await response.json();
    if (body.error) throw Error('venue_metadata_failed');
    return body;
  }

  private async page(host:string, query:Record<string,string>, stage:string, signal:AbortSignal) {
    const body=await this.request(host,query,stage,signal);
    return Array.isArray(body.query?.pages) ? body.query.pages : [];
  }

  // Only use the item attached to a single exact, co-located article.
  // P18 suggests a file. Commons remains the authority for media and rights.
  private async wikidata(venue:Venue,articles:Article[],signal:AbortSignal){
    const nearby=articles.filter(page=>{
      const point=page?.coordinates?.[0];
      return point && typeof page.title==='string' && normalized(page.title)===normalized(venue.name) &&
        111320*Math.hypot(point.lat-venue.latitude!,
          (point.lon-venue.longitude!)*Math.cos(venue.latitude!*Math.PI/180))<100;
    });
    const article=nearby[0],id=article?.pageprops?.wikibase_item;
    if(nearby.length!==1||!id||!/^Q[1-9]\d{0,11}$/.test(id)||article.pageimage)return null;
    const body=await this.request('https://www.wikidata.org',{action:'wbgetclaims',entity:id,property:'P18'},
      'place_image_wikidata',signal);
    if(!Array.isArray(body.claims?.P18))return null;
    const filenames=new Set<string>();
    for(const claim of body.claims.P18){
      const snak=claim?.mainsnak;
      if(!['normal','preferred'].includes(claim?.rank)||snak?.property!=='P18'||snak.datatype!=='commonsMedia')continue;
      const name=snak.datavalue?.value;
      if(typeof name==='string'&&name.length<=240)filenames.add(name);
    }
    if(filenames.size!==1)return null;
    return selectedFile(venue,[{...article,pageimage:[...filenames][0]}]);
  }

  private async resolve(venue:Venue,width:number) {
    const signal = AbortSignal.timeout(5000);
    // Wikimedia returns nearby events and historical entries as well as the venue.
    // Only coordinates leave the service. Select locally before requesting file rights.
    const useData=process.env.FIND_WIKIDATA_PHOTOS==='true';
    const articles = await this.page('https://en.wikipedia.org',{
      generator:'geosearch',ggscoord:venue.latitude+'|'+venue.longitude,ggsradius:'300',ggslimit:'50',
      ggsprimary:'primary',prop:useData?'pageimages|coordinates|pageprops':'pageimages|coordinates',
      ...(useData&&{ppprop:'wikibase_item'}),colimit:'50',piprop:'name',pilicense:'free',pilimit:'50',
    },'place_image_candidate',signal);
    const filename=selectedFile(venue,articles) ?? (useData ? await this.wikidata(venue,articles,signal) : null);
    if (!filename) return null;
    const files = await this.page('https://commons.wikimedia.org',{
      titles:'File:'+filename,prop:'imageinfo',iiprop:'url|size|extmetadata',iiurlwidth:String(width),
      iiextmetadatafilter:'Artist|LicenseUrl|Restrictions',
    },'place_image_rights',signal);
    const file = files.length===1 ? files[0] : null;
    if (file?.title && normalized(file.title)!==normalized('File:'+filename)) return null;
    const info = file?.imageinfo?.[0], meta = info?.extmetadata;
    if (!info || meta?.Restrictions?.value || typeof meta?.Artist?.value!=='string') return null;
    const author = meta.Artist.value.replace(/<[^>]*>/g,'').trim();
    if (!author || author.includes('&')) return null;
    return readPlaceImageResource({source:'wikimedia',uri:info.thumburl,width:info.thumbwidth,height:info.thumbheight,
      attribution:{sourceUrl:info.descriptionurl,licenseUrl:meta.LicenseUrl?.value,authors:[{name:author}]}});
  }
}
