import { venuePhotoIdentity, type StoredVenuePhoto } from './StoredVenuePhoto';
import type { CommonsVenuePhoto } from './CommonsVenuePhoto';
import { linkOperation } from '../../finops/meter';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlaceRecord } from '../domain/types';
import { SupabasePlaceRepository } from '../SupabasePlaceRepository';
import { PlacePhotoError, type PlacePhotoProvider } from './GooglePlacePhotoProvider';
import { readPlaceImageResource, type PlaceImageResponse } from './contract';

export type OwnedPhotoPlace = (user: string, id: string, importId?: string) => Promise<Pick<PlaceRecord, 'provider' | 'providerPlaceId'> & Partial<Pick<PlaceRecord,'name'|'latitude'|'longitude'|'officialPhoto'>> | null>;

/** Reuse canonical identity. This authorization path performs SELECTs only. */
export function supabaseOwnedPhotoPlace(db: SupabaseClient): OwnedPhotoPlace {
  const places = new SupabasePlaceRepository(db);
  return async (user,id,importId) => {
    const save = await places.findSaveByUserAndPlace(user,id);
    if (!save || save.removedAt) {
      if (!importId) return null;
      const imported = await db.from('user_imports').select('content_source_id').eq('id',importId).eq('user_id',user).is('hidden_at',null).maybeSingle();
      if (imported.error) throw new Error('place_photo_access_unavailable');
      if (!imported.data?.content_source_id) return null;
      const source = await db.from('content_source_places').select('id').eq('content_source_id',imported.data.content_source_id)
        .eq('place_id',id).eq('resolution_state','resolved').is('retired_at',null).limit(1).maybeSingle();
      if (source.error) throw new Error('place_photo_access_unavailable');
      if (!source.data) return null;
      await linkOperation(importId);
    }
    if (save && !save.removedAt && save.userImportId) await linkOperation(save.userImportId);
    return places.findPlaceById(id);
  };
}

export async function resolvePublicVenuePhoto(
  id: string, place: NonNullable<Awaited<ReturnType<OwnedPhotoPlace>>>,
  commons?: CommonsVenuePhoto, stored?: StoredVenuePhoto,
) {
  if (!place.name) return null;
  const discover = async () => {
    const record = place.officialPhoto as {providerPlaceId?:string;resource?:unknown}|undefined;
    if (record?.providerPlaceId===place.providerPlaceId) {
      const official=readPlaceImageResource(record.resource);
      const hosts=(process.env.FIND_OFFICIAL_PHOTO_HOSTS??'').split(',').map(host=>host.trim().toLowerCase());
      if (official?.source==='official' && hosts.includes(new URL(official.uri).hostname))
        return official;
    }
    return commons?.lookup({name:place.name!,latitude:place.latitude??null,longitude:place.longitude??null},640) ?? null;
  };
  if (!commons) return null;
  const identity = venuePhotoIdentity(place);
  return (stored ? stored.resolve(id,identity,discover) : discover()).catch(()=>null);
}

export class PlacePhotoService {
  private readonly budgets = new Map<string,{ since:number; count:number }>();
  constructor(private readonly owned: OwnedPhotoPlace, private readonly provider: PlacePhotoProvider, private readonly now = Date.now,
    private readonly commons?: CommonsVenuePhoto, private readonly stored?: StoredVenuePhoto) {}
  async read(user: string, id: string, width: number, importId?: string, googleOnly=false): Promise<PlaceImageResponse | null> {
    const place = await this.owned(user,id,importId);
    if (!place) return null; // Route returns the same 404 for all inaccessible identities.
    const regional = place.provider==='osm' || place.provider==='overture';
    if (place.provider !== 'google' && (!regional || googleOnly)) return { image:null };
    const now = this.now();
    for (const [key,value] of this.budgets) if (now-value.since >= 60000) this.budgets.delete(key);
    const budget = this.budgets.get(user) ?? { since:now,count:0 };
    if (budget.count >= 60 || this.budgets.size >= 1000 && !this.budgets.has(user)) return { image:null, failure:'rate_limit', retryAfterMs:60000 };
    budget.count++; this.budgets.set(user,budget);
    if (!googleOnly) {
      const image = await resolvePublicVenuePhoto(id, place, this.commons, this.stored);
      return regional ? {image} : {image,googlePlaceId:place.providerPlaceId};
    }
    try { return { image: await this.provider.photo(place.providerPlaceId,width), googlePlaceId:place.providerPlaceId }; }
    catch (error) { return { image:null, failure:error instanceof PlacePhotoError ? error.kind : 'transient', retryAfterMs:error instanceof PlacePhotoError ? error.retryAfterMs : 0 }; }
  }
}
