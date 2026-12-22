import type { PlaceRecord } from '../domain/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeImage, sniffImage } from '../../user-import/media/imageCodec';
import { createHash } from 'node:crypto';
import { localEvent, measured } from '../../finops/meter';
import { readPlaceImageResource, type PlaceImageResource } from './contract';

type Resource = PlaceImageResource | null;
const bucket = 'venue-thumbnails';
const limit = 4 * 1024 * 1024;

export function venuePhotoIdentity(place: Pick<PlaceRecord,'providerPlaceId'> & Partial<PlaceRecord>) {
  return JSON.stringify([place.providerPlaceId,place.name,place.latitude,place.longitude,place.officialPhoto??null]);
}

// Caller has already authorized this canonical place. Never accept a capture or Google resource.
export class StoredVenuePhoto {
  private readonly pending = new Map<string,Promise<Resource>>();
  constructor(private readonly db: SupabaseClient) {}

  async read(id: string, identity: string): Promise<Resource> {
    const {data,error} = await this.db.from('places').select('public_image_result').eq('id',id).maybeSingle();
    if (error) throw error;
    return this.validated(data?.public_image_result, identity);
  }

  // Only pass IDs from an already authorized page. Project exactly the fields used by venuePhotoIdentity.
  async readPage(ids: string[]) {
    const images = new Map<string,Resource>();
    if (!ids.length) return images;
    const {data,error} = await this.db.from('places')
      .select('id,provider_place_id,name,latitude,longitude,official_photo,public_image_result')
      .in('id',ids).abortSignal(AbortSignal.timeout(4000));
    if (error) throw error;
    for (const row of data ?? []) {
      const identity = venuePhotoIdentity({
        providerPlaceId:String(row.provider_place_id),name:String(row.name),
        latitude:typeof row.latitude==='number'?row.latitude:null,
        longitude:typeof row.longitude==='number'?row.longitude:null,
        officialPhoto:row.official_photo,
      });
      images.set(row.id,this.validated(row.public_image_result,identity));
    }
    return images;
  }

  private validated(result: {identity?:unknown;resource?:unknown}|null, identity:string): Resource {
    if (!result || result.identity !== identity) return null;
    const resource = readPlaceImageResource(result.resource);
    if (resource?.source === 'official') {
      const hosts=(process.env.FIND_OFFICIAL_PHOTO_HOSTS??'').split(',').map(host=>host.trim().toLowerCase());
      if (!hosts.includes(new URL(resource.uri).hostname)) return null;
    }
    return resource && resource.source !== 'google_places' ? resource : null;
  }

  async resolve(id: string, identity: string, discover: () => Promise<Resource>): Promise<Resource> {
    const key = id+':'+identity;
    const active = this.pending.get(key);
    if (active) { await localEvent('place_image_shared_lookup',{cache_hit:1}); return active; }
    const task = this.load(id,identity,discover).finally(()=>this.pending.delete(key));
    this.pending.set(key,task);
    return task;
  }

  private async load(id:string, identity:string, discover:()=>Promise<Resource>) {
    const cached = await this.read(id,identity);
    if (cached) { await localEvent('place_image_stored_hit',{cache_hit:1}); return cached; }
    const lease = new Date(Date.now()+120000).toISOString();
    const rows = this.db.from('places');
    const claim = await rows.update({public_image_lookup_after:lease}).eq('id',id)
      .lt('public_image_lookup_after',new Date().toISOString()).select('id').maybeSingle();
    if (claim.error) throw claim.error;
    if (!claim.data) { await localEvent('place_image_lookup_suppressed',{cache_hit:1}); return null; }
    const resource = readPlaceImageResource(await discover());
    let result: Resource = null;
    if (resource && resource.source !== 'google_places') {
      const image = await measured(resource.source,'place_thumbnail_download',async () => {
        const response = await fetch(resource.uri,{headers:{'User-Agent':'MystashFind/1.0 (https://mystash.in; venue thumbnail)'},redirect:'error',signal:AbortSignal.timeout(5000)});
        if (!response.ok || !response.body || Number(response.headers.get('content-length'))>limit) throw Error('invalid_thumbnail');
        const chunks: Buffer[] = [];
        let length = 0;
        const reader = response.body.getReader();
        for (;;) {
          const {value,done} = await reader.read();
          if (done) break;
          length += value.length;
          if (length > limit) { await reader.cancel(); throw Error('oversized_thumbnail'); }
          chunks.push(Buffer.from(value));
        }
        const bytes = Buffer.concat(chunks);
        const mime = sniffImage(bytes);
        if (!mime) throw Error('unsupported_thumbnail');
        return {bytes,mime};
      }, r=>({units:{},complete:true,counters:{requests:1,bytes:r.bytes.length}}));
      const thumbnail = await measured('local','place_thumbnail_resize',
        ()=>normalizeImage(image.bytes,image.mime),
        resized=>({units:{},complete:true,counters:{input_bytes:image.bytes.length,output_bytes:resized.thumbnail.length}}));
      const path = id+'/'+createHash('sha256').update(thumbnail.thumbnail).digest('hex');
      const storage = this.db.storage.from(bucket);
      const upload = await measured('supabase','place_thumbnail_store',async()=>{
        const uploaded=await storage.upload(path,thumbnail.thumbnail,{contentType:'image/jpeg',upsert:true});
        if(uploaded.error) throw uploaded.error;
        return uploaded;
      },()=>({units:{},complete:true,counters:{requests:1,bytes:thumbnail.thumbnail.length}}));
      result = {...resource,thumbnailUrl:storage.getPublicUrl(upload.data!.path).data.publicUrl};
    }
    const saved = await rows.update({public_image_result:result?{identity,resource:result}:null,
      public_image_lookup_after:new Date(Date.now()+86400000).toISOString()}).eq('id',id).eq('public_image_lookup_after',lease);
    if(saved.error) throw saved.error;
    return result;
  }
}
