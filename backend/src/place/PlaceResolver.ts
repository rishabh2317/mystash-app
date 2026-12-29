import {regionalLookup} from './regionalIndex';
import {addResource} from '../finops/meter';
import { videoVersion } from '../stages/findVideoPolicy';
import { foldLocation, foldPlace } from './placeClassification';
import { dedupePlaceMentions } from './placeMentionDedupe';
import { isGeographyOnly } from './placeClassification';
import { assertImportWorkActive, importWorkContext, mapImportConcurrent } from '../user-import/workContext';
import { logger } from '../logger';
import { decidePlaceMention } from './decidePlaceMention';
import { placeHypothesisKey } from './domain/hypothesisKey';
import type { InsertUnresolvedHypothesisRow, PlaceUnresolvedReason } from './domain/types';
import type { ExtractedPlaceMention } from './parseReasonerPayload';
import { matchPlaceIdentity, type PlaceSearchCandidate } from './placeIdentityMatch';
import { specificMention } from './placeMaySearch';
import { PlaceRepositoryError, type PlaceRepository } from './PlaceRepository';
import {
  DEFAULT_PLACE_SEARCH_TIMEOUT_MS,
  searchPlacesWithTimeout,
  type PlaceSearchProvider,
} from './PlaceSearchProvider';

export type PlaceResolutionSummary = {
  kept: number;
  discarded: number;
  leads: number;
  resolved: number;
};

/**
 * Runs the identity gate for one content source and writes the outcome.
 * A canonical places row is inserted only for a resolved decision.
 */
export class PlaceResolver {
  constructor(
    private readonly repository: PlaceRepository,
    private readonly search: PlaceSearchProvider,
    private readonly timeoutMs = DEFAULT_PLACE_SEARCH_TIMEOUT_MS,
    private readonly regional = regionalLookup,
  ) {}

  async resolveMentions(input: {
    contentSourceId: string;
    imports: Array<{ id: string; userId: string }>;
    mentions: ExtractedPlaceMention[];
    provisional?: boolean;
  }): Promise<PlaceResolutionSummary> {
    const summary: PlaceResolutionSummary = { kept: 0, discarded: 0, leads: 0, resolved: 0 };

    const unique = dedupePlaceMentions(input.mentions);
    summary.discarded += input.mentions.filter(isGeographyOnly).length;
    await mapImportConcurrent(unique, 2, async (mention) => {
      try {
        assertImportWorkActive();
        const outcome = await this.resolveMention(input.contentSourceId, input.imports, mention, input.provisional);
        if (outcome.discarded) {
          summary.discarded += 1;
          return;
        }
        summary.kept += 1;
        summary.leads += outcome.leads;
        if (outcome.resolved) summary.resolved += 1;
      } catch (err) {
        assertImportWorkActive();
        if (err instanceof Error && err.message.includes('IMPORT_WORK_STALE')) throw err;
        logger.warn(
          { err, contentSourceId: input.contentSourceId },
          'place.resolution.failed',
        );
        if (!specificMention(mention)) {
          summary.discarded += 1;
          return;
        }
        if (input.provisional) return;
        const saved = await this.saveUnresolved(input.contentSourceId, input.imports, mention, 'provider_failed');
        summary.kept += 1;
        summary.leads += saved.leads;
      }
    });

    // Re-extraction is additive: absence is not evidence to delete a user save.
    return summary;
  }

  private async resolveMention(
    contentSourceId: string,
    imports: Array<{ id: string; userId: string }>,
    mention: ExtractedPlaceMention,
    provisional = false,
  ): Promise<{ discarded: boolean; hypothesisKey: string; leads: number; resolved: boolean }> {
    const fields = hypothesisFields(contentSourceId, mention, 'pending_resolution');
    const existing = await this.repository.findHypothesis(contentSourceId, placeHypothesisKey({
      extractedName: mention.name,
      evidence:mention.evidence,
      locality: mention.locality,
      city: mention.city,
      region: mention.region,
      country: mention.country,
      mentionedAddress: mention.mentionedAddress,
    }));
    if (existing?.resolutionState === 'resolved' && existing.placeId) {
      const hypothesis = await this.repository.upsertHypothesis(fields);
      const attached = await this.attachImports(imports, hypothesis.id, contentSourceId, hypothesis.placeId);
      logger.info(
        { contentSourceId, placeId: hypothesis.placeId },
        'place.match.accepted',
      );
      return { discarded: false, hypothesisKey: hypothesis.hypothesisKey, leads: attached.leads, resolved: true };
    }

    let candidates: PlaceSearchCandidate[] = [];
    const started = Date.now();
    let provider=this.search.name;
    const identity={...mention};
    const decision = await decidePlaceMention(identity, async (query) => {
      if (mention.city && mention.mentionedAddress && /\d/.test(mention.mentionedAddress)) {
        const saved = await this.repository.findAddressMatches(this.search.name, mention.name, mention.mentionedAddress, mention.city).catch(() => []);
        assertImportWorkActive();
        if (saved.length === 1 && matchPlaceIdentity(mention, saved).outcome === 'resolved') {
          candidates = saved;
          return { ok: true, candidates };
        }
      }
      // Reuse an exact, branch-specific canonical record across different videos.
      // A saturated lookup can hide another branch. Always fall through on ambiguity.
      if (videoVersion.getStore()==='v2' && this.repository.findPhotoCandidates &&
          this.search.name==='google' && mention.city && mention.locality &&
          foldLocation(mention.city)!==foldLocation(mention.locality)) {
        const cached = await this.repository.findPhotoCandidates(mention.name).catch(()=>[]);
        assertImportWorkActive();
        const exact=cached.filter(row=>row.provider===this.search.name && foldPlace(row.name)===foldPlace(mention.name) &&
          foldLocation(row.city)===foldLocation(mention.city) && foldLocation(row.locality)===foldLocation(mention.locality));
        if(cached.length<6 && exact.length===1 && matchPlaceIdentity(mention,exact).outcome==='resolved'){
          candidates=exact;
          return {ok:true,candidates};
        }
      }
      if (videoVersion.getStore()==='v2' && this.search.name==='google') {
        const local=this.regional(mention);
        if(local){
          provider=local.place.provider;
          candidates=[local.place];
          if(local.alias) identity.evidence={...mention.evidence,aliases:[local.place.name]};
          return {ok:true,candidates};
        }
      }
      logger.info({ contentSourceId, query }, 'place.search.started');
      const work = importWorkContext.getStore();
      const key = `${this.search.name}:${query.trim().toLowerCase()}`;
      const cached = work?.placeSearches?.get(key);
      if(!cached && videoVersion.getStore()==='v2' && this.search.name==='google') addResource('find_place_google_fallback');
      const pending = cached ?? searchPlacesWithTimeout(this.search, query, this.timeoutMs, work?.signal);
      work?.placeSearches?.set(key, pending);
      const attempt = await pending;
      assertImportWorkActive();
      logger.info(
        {
          contentSourceId,
          durationMs: Date.now() - started,
          candidateCount: attempt.ok ? attempt.candidates.length : 0,
          ok: attempt.ok,
        },
        'place.search.completed',
      );
      if (attempt.ok) candidates = attempt.candidates;
      return attempt;
    });

    if (decision.outcome === 'discarded') {
      logger.info({ contentSourceId, reason: decision.reason }, 'place.discarded');
      return { discarded: true, hypothesisKey: '', leads: 0, resolved: false };
    }

    if (decision.outcome === 'unresolved') {
      if (provisional) return { discarded: false, hypothesisKey: '', leads: 0, resolved: false };
      if (!decision.searched) {
        logger.info({ contentSourceId, reason: decision.reason }, 'place.search.skipped');
      } else if (decision.reason === 'provider_failed') {
        logger.warn({ contentSourceId, reason: decision.reason }, 'place.resolution.failed');
      } else {
        logger.info(
          { contentSourceId, reason: decision.reason },
          decision.reason === 'ambiguous' ? 'place.match.ambiguous' : 'place.match.rejected',
        );
      }
      const saved = await this.saveUnresolved(contentSourceId, imports, mention, decision.reason);
      return { discarded: false, hypothesisKey: saved.hypothesisKey, leads: saved.leads, resolved: false };
    }

    const candidate = candidates.find((row) => row.providerPlaceId === decision.providerPlaceId) ?? null;
    if (!candidate) {
      const saved = await this.saveUnresolved(contentSourceId, imports, mention, 'provider_failed');
      return { discarded: false, hypothesisKey: saved.hypothesisKey, leads: saved.leads, resolved: false };
    }

    assertImportWorkActive();
    const resolved = await this.repository.resolveHypothesis(fields, {
      provider, providerPlaceId: candidate.providerPlaceId, name: candidate.name,
      locality: candidate.locality, city: candidate.city, region: candidate.region, country: candidate.country,
      category: candidate.category, formattedAddress: candidate.formattedAddress, latitude: candidate.latitude,
      longitude: candidate.longitude, mapsUrl: candidate.mapsUrl,
    });
    const attached = await this.attachImports(imports, resolved.id, contentSourceId, resolved.placeId);
    logger.info(
      { contentSourceId, providerPlaceId: candidate.providerPlaceId, placeId: resolved.placeId },
      'place.match.accepted',
    );
    return { discarded: false, hypothesisKey: resolved.hypothesisKey, leads: attached.leads, resolved: true };
  }

  private async saveUnresolved(
    contentSourceId: string,
    imports: Array<{ id: string; userId: string }>,
    mention: ExtractedPlaceMention,
    reason: PlaceUnresolvedReason,
  ): Promise<{ hypothesisKey: string; leads: number }> {
    const hypothesis = await this.repository.upsertHypothesis(
      hypothesisFields(contentSourceId, mention, reason),
    );
    const attached = await this.attachImports(imports, hypothesis.id, contentSourceId, null);
    if (attached.leads > 0) {
      logger.info(
        { contentSourceId, contentSourcePlaceId: hypothesis.id, reason },
        'place.lead.saved',
      );
    }
    return { hypothesisKey: hypothesis.hypothesisKey, leads: attached.leads };
  }

  private async attachImports(
    imports: Array<{ id: string; userId: string }>,
    contentSourcePlaceId: string,
    contentSourceId: string,
    placeId: string | null,
  ): Promise<{ leads: number }> {
    let leads = 0;
    for (const userImport of imports) {
      try {
        const existing = await this.repository.findSaveByUserAndHypothesis(userImport.userId, contentSourcePlaceId);
        // A canonical card/hypothesis may already exist for another URL imported by
        // this user. The current import still needs its own attribution edge.
        const attach = () => this.repository.insertLead({ userId: userImport.userId,
          contentSourcePlaceId, contentSourceId, userImportId: userImport.id });
        if (placeId) {
          if (existing?.placeId === placeId) { await attach(); continue; }
          if (existing) {
            const upgraded = await this.repository.upgradeLead(existing.id, placeId);
            await attach();
            logger.info(
              {
                contentSourceId,
                userId: userImport.userId,
                placeId,
                merged: upgraded.merged,
              },
              upgraded.merged ? 'place.lead.upgraded' : 'place.attached',
            );
            continue;
          }
          try {
            await this.repository.insertLead({
              userId: userImport.userId,
              contentSourcePlaceId,
              contentSourceId,
              userImportId: userImport.id,
            });
            logger.info({ contentSourceId, userId: userImport.userId, placeId }, 'place.attached');
          } catch (err) {
            if (err instanceof PlaceRepositoryError && err.code === 'duplicate') {
              logger.info(
                { contentSourceId, userId: userImport.userId, placeId, merged: true },
                'place.lead.upgraded',
              );
              continue;
            }
            throw err;
          }
          continue;
        }

        if (existing) { await attach(); continue; }
        try {
          const save = await this.repository.insertLead({
            userId: userImport.userId,
            contentSourcePlaceId,
            contentSourceId,
            userImportId: userImport.id,
          });
          if (!save.placeId) leads += 1;
        } catch (err) {
          if (err instanceof PlaceRepositoryError && err.code === 'duplicate') continue;
          throw err;
        }
      } catch {
        assertImportWorkActive();
        logger.warn({ userImportId: userImport.id }, 'place.stash_sync.deferred');
      }
    }
    return { leads };
  }
}

function hypothesisFields(
  contentSourceId: string,
  mention: ExtractedPlaceMention,
  unresolvedReason: PlaceUnresolvedReason,
): InsertUnresolvedHypothesisRow {
  return {
    contentSourceId,
    extractedName: mention.name,
    unresolvedReason,
    category: mention.category,
    locality: mention.locality,
    city: mention.city,
    region: mention.region,
    country: mention.country,
    mentionedAddress: mention.mentionedAddress,
    confidence: mention.confidence,
    evidence: mention.evidence,
    sources: mention.sources,
  };
}
