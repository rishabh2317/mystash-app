import { linkOperation } from '../../finops/meter';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentSourcePlaceRecord } from '../domain/types';
import { SupabasePlaceRepository } from '../SupabasePlaceRepository';
import { decidePlaceMention } from '../decidePlaceMention';
import { placeMaySearch } from '../placeMaySearch';
import { searchPlacesWithTimeout, DEFAULT_PLACE_SEARCH_TIMEOUT_MS, type PlaceSearchProvider } from '../PlaceSearchProvider';
import type { PlaceSearchCandidate } from '../placeIdentityMatch';
import type { CommonsVenuePhoto } from './CommonsVenuePhoto';
import { PlacePhotoService, type OwnedPhotoPlace } from './PlacePhotoService';
import type { PlacePhotoProvider } from './GooglePlacePhotoProvider';

type MatchedVenue = NonNullable<Awaited<ReturnType<OwnedPhotoPlace>>>;
export type OwnedPhotoLead = (user: string, id: string, importId?: string) => Promise<ContentSourcePlaceRecord | null>;

/** Authorize existing personal membership or an owned, visible Find. No writes. */
export function supabaseOwnedPhotoLead(db: SupabaseClient): OwnedPhotoLead {
  const places = new SupabasePlaceRepository(db);
  return async (user, id, importId) => {
    const lead = await places.findHypothesisById(id);
    if (!lead || lead.retiredAt) return null;
    const save = await places.findSaveByUserAndHypothesis(user, id);
    if (save && !save.removedAt) return lead;
    if (!importId) return null;
    const imported = await db.from('user_imports').select('content_source_id').eq('id', importId)
      .eq('user_id', user).is('hidden_at', null).maybeSingle();
    if (imported.error) throw new Error('place_photo_access_unavailable');
    if (imported.data?.content_source_id !== lead.contentSourceId) return null;
    await linkOperation(importId);
    return lead;
  };
}

/** Display-only lookup: an image never verifies a lead or creates canonical rows. */
export class PlaceLeadPhotoService {
  private readonly photos: PlacePhotoService;
  private readonly budgets = new Map<string, { since: number; count: number }>();
  private readonly cooldowns = new Map<string, number>();
  // Short-lived matched venue identity, scoped to owner and unchanged evidence. No photo metadata/bytes.
  private readonly selections = new Map<string, { context: string; venue: MatchedVenue; until: number }>();
  private readonly pending = new Map<string, Promise<MatchedVenue | null>>();

  constructor(private readonly owned: OwnedPhotoLead, search: PlaceSearchProvider, provider: PlacePhotoProvider, now = Date.now, commons?: CommonsVenuePhoto) {
    this.photos = new PlacePhotoService(async (user, id, importId) => {
      const lead = await owned(user, id, importId);
      if (!lead || lead.retiredAt) return null;
      const mention = { ...lead, name: lead.extractedName };
      if (!placeMaySearch(mention)) return null;
      const key = `${user}:${id}`;
      const context = createHash('sha256').update(JSON.stringify([lead.extractedName, lead.locality, lead.city, lead.region, lead.country, lead.category, lead.mentionedAddress, lead.evidence])).digest('hex');
      const current = this.pending.get(`${key}:${context}`);
      if (current) return current;
      const time = now();
      for (const [k, value] of this.selections) if (value.until <= time) this.selections.delete(k);
      const selected = this.selections.get(key);
      if (selected?.context === context) return selected.venue;
      for (const [k, until] of this.cooldowns) if (until <= time) this.cooldowns.delete(k);
      for (const [k, value] of this.budgets) if (time - value.since >= 60000) this.budgets.delete(k);
      const budget = this.budgets.get(user) ?? { since: time, count: 0 };
      // Bound extra discovery separately from the existing photo budget. No retry loop.
      if ((this.cooldowns.get(key) ?? 0) > time || budget.count >= 6 || this.pending.size >= 3
        || this.cooldowns.size >= 1000 || this.selections.size >= 1000 || this.budgets.size >= 1000 && !this.budgets.has(user)) return null;
      budget.count++; this.budgets.set(user, budget); this.cooldowns.set(key, time + 60000);
      const work = (async () => {
        let candidates: PlaceSearchCandidate[] = [];
        const decision = await decidePlaceMention(mention, async query => {
          const attempt = await searchPlacesWithTimeout(search, query, DEFAULT_PLACE_SEARCH_TIMEOUT_MS);
          if (attempt.ok) candidates = attempt.candidates;
          return attempt;
        });
        if (decision.outcome !== 'resolved') return null;
        const match = candidates.find(candidate => candidate.providerPlaceId === decision.providerPlaceId);
        const venue = { provider: 'google', providerPlaceId: decision.providerPlaceId, name: match?.name, latitude: match?.latitude, longitude: match?.longitude };
        this.selections.set(key, { context, venue, until: time + 60000 });
        return venue;
      })();
      this.pending.set(`${key}:${context}`, work);
      try { return await work; } finally { this.pending.delete(`${key}:${context}`); }
    }, provider, now, commons);
  }

  async read(user: string, id: string, width: number, importId?: string, googleOnly = false) {
    if (!googleOnly) return await this.owned(user,id,importId) ? {image:null} : null;
    return this.photos.read(user, id, width, importId, googleOnly);
  }
}
