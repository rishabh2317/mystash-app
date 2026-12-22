/** Google resources are transient. Approved public sources retain file-level provenance. */
import { isPubliclyRoutableHost } from '../../user-import/domain/hostSafety';
type GooglePlaceImage = {
  source: 'google_places';
  uri: string;
  width: number;
  height: number;
  cachePolicy: 'none';
  attribution: {
    provider: 'Google Maps';
    sourceUrl: string;
    reportUrl: string | null;
    authors: { name: string; url: string | null; avatar: string | null }[];
    providers: { name: string; url: string | null }[];
  };
};
export type CommonsImage = Omit<GooglePlaceImage,'source'|'attribution'> & {
  source: 'wikimedia'; thumbnailUrl?:string;
  attribution: Omit<GooglePlaceImage['attribution'],'provider'> & {
    provider: 'Wikimedia Commons'; license: string; licenseUrl: string;
  };
};
export type OfficialImage = Omit<CommonsImage,'source'|'attribution'> & {
  source:'official'; attribution:Omit<CommonsImage['attribution'],'provider'> & {provider:string};
};
export type PlaceImageResource = GooglePlaceImage | CommonsImage | OfficialImage;

function httpsHost(value: unknown, hostname: string): string | null {
  const safe = attributionLink(value);
  if (!safe) return null;
  return new URL(safe).hostname === hostname ? safe : null;
}

export type PlacePhotoFailure = 'timeout' | 'expired' | 'rate_limit' | 'transient' | 'invalid';
export type PlaceImageResponse = { image: PlaceImageResource | null; googlePlaceId?: string; failure?: PlacePhotoFailure; retryAfterMs?: number };

export function attributionLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  try { const url=new URL(raw);return url.protocol==='https:' && !url.username && !url.password && !url.port && isPubliclyRoutableHost(url.hostname) ? url.href : null; }
  catch { return null; }
}

/** A mirror may only point into this deployment's public, service-written thumbnail bucket. */
function thumbnail(raw: unknown) {
  const value = attributionLink(raw);
  if (!value) return {};
  const url = new URL(value);
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  if (!base || url.origin !== new URL(base).origin || url.search || url.hash ||
      !/^\/storage\/v1\/object\/public\/venue-thumbnails\/[0-9a-f-]{36}\/[a-f0-9]{64}$/.test(url.pathname)) return {};
  return {thumbnailUrl:value};
}

/** No key-bearing URLs, arbitrary schemes, user-info or custom ports. */
export function googleContentUrl(raw: unknown, kind: 'image' | 'link'): string | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.searchParams.has('key')) return null;
    const host = url.hostname.toLowerCase();
    const matches = (root: string) => host === root || host.endsWith('.' + root);
    return (kind === 'image' ? matches('googleusercontent.com') || matches('ggpht.com') : matches('google.com') || host === 'maps.app.goo.gl') ? url.href : null;
  } catch { return null; }
}

// Accept only explicit Commons file licenses. Preserve version and jurisdiction
// in the credit, including the share-alike license for the resized preview.
function commonsLicense(raw:unknown) {
  if (typeof raw!=='string') return null;
  const match=/^https?:\/\/creativecommons\.org\/(publicdomain\/zero\/1\.0|licenses\/(by|by-sa)\/(2\.0|2\.5|3\.0|4\.0)(?:\/(de))?)(?:\/deed\.[a-z-]+|\/)?$/.exec(raw);
  if (!match || (match[4] && match[3] !== "3.0")) return null;
  const license=match[2] ? 'CC '+match[2].toUpperCase()+' '+match[3]+(match[4]?' '+match[4].toUpperCase():'') : 'CC0 1.0';
  return {license,licenseUrl:'https://creativecommons.org/'+match[1]+'/'};
}

function commonsFile(raw:unknown) {
  const direct=httpsHost(raw,'upload.wikimedia.org');
  if (direct) return direct;
  const thumb=httpsHost(raw,'thumb.wikimedia.org');
  if (!thumb) return null;
  const url=new URL(thumb);
  if (!url.pathname.startsWith('/wikipedia/commons/thumb/')) return null;
  url.hostname='upload.wikimedia.org';
  url.search='';
  return url.href;
}

/** Fail closed on API/version errors rather than crashing an otherwise usable card. */
export function readPlaceImageResource(value: unknown): PlaceImageResource | null {
  if (!value || typeof value!=='object') return null;
  const p=value as PlaceImageResource;
  if (p.source === 'official') {
    const uri=attributionLink(p.uri), page=attributionLink(p.attribution?.sourceUrl);
    const license=httpsHost(p.attribution?.licenseUrl,'creativecommons.org');
    const creator=p.attribution?.authors?.[0]?.name;
    if (!uri || !page || !license || new URL(uri).hostname!==new URL(page).hostname ||
        !['/publicdomain/zero/1.0/','/licenses/by/4.0/'].includes(new URL(license).pathname) ||
        !Number.isSafeInteger(p.width) || !Number.isSafeInteger(p.height) || Math.min(p.width,p.height)<=0 ||
        typeof creator!=='string' || !creator.trim() || creator.length>240 || /[<>]/.test(creator)) return null;
    return {...thumbnail(p.thumbnailUrl),source:'official',uri,width:p.width,height:p.height,cachePolicy:'none',
      attribution:{provider:new URL(page).hostname,sourceUrl:page,licenseUrl:license,
        license:new URL(license).pathname.includes('/zero/')?'CC0 1.0':'CC BY 4.0',
        authors:[{name:creator,url:null,avatar:null}],reportUrl:null,providers:[]}};
  }
  if (p.source === 'wikimedia') {
    const uri = commonsFile(p.uri);
    const sourceUrl = httpsHost(p.attribution?.sourceUrl, 'commons.wikimedia.org');
    const rights = commonsLicense(p.attribution?.licenseUrl);
    const author = p.attribution?.authors?.[0]?.name;
    if (!uri || !sourceUrl || !new URL(sourceUrl).pathname.startsWith('/wiki/File:') ||
        !rights ||
        !Number.isSafeInteger(p.width) || !Number.isSafeInteger(p.height) || Math.min(p.width,p.height) <= 0 ||
        typeof author !== 'string' || !author.trim() || author.length > 240 || /[<>]/.test(author)) return null;
    return { ...thumbnail(p.thumbnailUrl),source:'wikimedia', cachePolicy:'none', uri, width:p.width, height:p.height,
      attribution:{provider:'Wikimedia Commons',sourceUrl,reportUrl:null,providers:[],
        ...rights,
        authors:[{name:author,url:null,avatar:null}]} };
  }
  const uri=googleContentUrl(p.uri,'image'),sourceUrl=googleContentUrl(p.attribution?.sourceUrl,'link');
  if(p.source!=='google_places'||p.cachePolicy!=='none'||!uri||!sourceUrl||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<=0||p.height<=0||!Array.isArray(p.attribution?.authors))return null;
  const people=(rows:unknown)=>Array.isArray(rows)?rows.flatMap(row=>row&&typeof row.name==='string'&&row.name.trim()
    ?[{name:row.name,url:attributionLink(row.url),avatar:googleContentUrl(row.avatar,'image')}]:[]):[];
  return {source:'google_places',cachePolicy:'none',width:p.width,height:p.height,uri,attribution:{provider:'Google Maps',sourceUrl,reportUrl:googleContentUrl(p.attribution.reportUrl,'link'),
    authors:people(p.attribution.authors),providers:people(p.attribution.providers).map(({name,url})=>({name,url}))}};
}
