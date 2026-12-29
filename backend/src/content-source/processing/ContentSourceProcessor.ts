import {assignedVersion,complete,videoVersion,videoLimit,type VideoCoverage} from '../../stages/findVideoPolicy';
import { warmVenuePhotos } from '../../place/photos/venueWarmup';
import { YoutubeEvidenceExhausted } from '../../providers/video/VideoProvider';
import {captureFindBudget,withFindBudget} from '../../product-intelligence/budget';
import { progressiveRows } from './progressiveRows';
import { requestedBranches,needsCoverage } from '../../user-import/share/branchScope';
import { withOperation, localEvent } from '../../finops/meter';
import { YoutubeRateLimited } from '../../providers/video/youtubeCooldown';
import { abortImportOperation, assertImportWorkActive, importWorkContext, StaleImportWorkError, ImportWorkBusyError } from '../../user-import/workContext';
import { privateImageContext } from '../../user-import/media/privacy';
import { importExtractionVersion, runImportWork } from '../../user-import/ImportProgressRepository';
import type { ImportProgressRepository, ImportProgress } from '../../user-import/ImportProgressRepository';
import { syncImportPlaces } from '../../place/syncImportPlaces';
import { getPipelineConfig } from '../../config/pipelineConfig';
import type { ContentSourceRepository } from '../ContentSourceRepository';
import { buildContentSourceEventPayload } from '../domain/events';
import { shouldClaimForProcessing } from '../domain/lifecycle';
import type { ContentSourceRecord, InsertContentSourceProductRow, VideoExtractionPortResult } from '../domain/types';
import type { ContentSourceProcessingJobData } from '../jobs/jobIdentity';
import { contentSourceProcessingJobId } from '../jobs/jobIdentity';
import { emitContentSourceEvent } from '../observability';
import type {
  UserImportLookupPort,
  VideoExtractionPort,
  WebEnrichmentPort,
  ContentSourceResolutionPort,
} from '../ports';
import { CONTENT_SOURCE_PROCESSOR_VERSION, ContentSourceTerminalError } from './errors';
import { mapExtractedProducts, limitProductsForUserImport } from './mapCandidates';
import { logger } from '../../logger';
import type { PlaceRepository } from '../../place/PlaceRepository';
import type { PlaceResolutionSummary } from '../../place/PlaceResolver';
import { persistUnresolvedPlaceLeads } from '../../place/persistUnresolvedPlaceLeads';
import { dropProductsMatchingKeptPlaces } from '../../place/dropProductsMatchingKeptPlaces';
import { placeHypothesisKey } from '../../place/domain/hypothesisKey';
import type { ExtractedPlaceMention } from '../../place/parseReasonerPayload';

export type ContentSourceProcessContext = {
  attemptsMade: number;
  maxAttempts: number;
};

export type ContentSourceProcessorDeps = {
  sources: ContentSourceRepository;
  claimVisualRecovery?:(sourceId:string,attemptId:string,importId:string)=>Promise<string|null>;
  hasPersistedResults?:(imports:Array<{id:string;userId:string}>)=>Promise<boolean>;
  progress?: ImportProgressRepository;
  userImports: UserImportLookupPort;
  video: VideoExtractionPort;
  image?: VideoExtractionPort;
  web: WebEnrichmentPort;
  now?: () => Date;
  processorVersion?: string;
  resolution?: ContentSourceResolutionPort | null;
  /** When set without a resolver, specific video place mentions are saved as unresolved leads. */
  enrichPlacePhoto?: (id: string) => Promise<void>;
  places?: PlaceRepository | null;
  /** When set, video place mentions are resolved. Canonical rows are written only on an accepted match. */
  placeResolver?: ContentSourcePlaceResolutionPort | null;
};

export type ContentSourcePlaceResolutionPort = {
  resolveMentions(input: {
    contentSourceId: string;
    imports: Array<{ id: string; userId: string;interestNote?:string|null;interestKind?:import('../../user-import/share/contracts').ShareIntent['kind'] }>;
    mentions: ExtractedPlaceMention[];
    provisional?: boolean;
  }): Promise<PlaceResolutionSummary>;
};

/**
 * Global content-source processing. Work identity is contentSourceId.
 * userImportId on the job is tracing only — results belong to the content source.
 */
export class ContentSourceProcessor {
  constructor(private readonly deps: ContentSourceProcessorDeps) {}

  async process(
    data: ContentSourceProcessingJobData,
    ctx: ContentSourceProcessContext = { attemptsMade: 0, maxAttempts: 3 },
  ): Promise<void> {
    return withOperation({id:data.userImportId, kind:'find',action:'extract'}, () => this.processScoped(data,ctx),ctx.attemptsMade);
  }

  private async processScoped(data: ContentSourceProcessingJobData, ctx: ContentSourceProcessContext): Promise<void> {
    const privateSource=await this.deps.sources.findById(data.contentSourceId);
    if(privateSource?.mediaKind==='IMAGE') {
      const owners=await this.deps.userImports.listByContentSourceId(privateSource.id);
      if(!owners.length)return;
      if(!privateSource.ownerId||owners.some(row=>row.userId!==privateSource.ownerId))throw new Error('Private image ownership mismatch');
      if(!privateImageContext.getStore())return privateImageContext.run(true,()=>this.processScoped(data,ctx)).catch(error=>{
        if(error instanceof ImportWorkBusyError||error instanceof StaleImportWorkError)throw error;
        throw new Error('Private image processing failed');
      });
    }
    if (privateSource?.mediaKind==='VIDEO' && !videoVersion.getStore()) {
      const version = process.env.FIND_VIDEO_VERSION === 'both' && privateSource.findVersion
        ? privateSource.findVersion : assignedVersion(privateSource.id);
      return videoVersion.run(version,async()=>{
        if (version==='v2' || process.env.FIND_VIDEO_VERSION==='both') await localEvent('find_video_version',{version:version==='v2'?2:1});
        return this.processClaim(data,ctx,privateSource);
      });
    }
    return this.processClaim(data,ctx,privateSource);
  }

  private async processClaim(data:ContentSourceProcessingJobData,ctx:ContentSourceProcessContext,privateSource:ContentSourceRecord|null) {
    if (this.deps.progress) {
      const source = privateSource;
      if (!source || !shouldClaimForProcessing(source.processingStatus)) {
        await localEvent('source_reuse',{ready:source?.processingStatus==='READY' ? 1 : 0});
        return;
      }
      await runImportWork(this.deps.progress, data.contentSourceId,
        (reporting, previous) => this.processOwned(data, ctx, reporting, previous));
    } else await this.processOwned(data, ctx);
  }

  private async processOwned(data: ContentSourceProcessingJobData, ctx: ContentSourceProcessContext,
    ownedReporting?: ImportProgress, previousReporting?: ImportProgress | null): Promise<void> {
    const started = this.now();
    const source = await this.deps.sources.findById(data.contentSourceId);
    if (!source) {
      emitContentSourceEvent(
        'ContentSourceProcessingFailed',
        buildContentSourceEventPayload({
          contentSourceId: data.contentSourceId,
          platform: null,
          externalId: null,
          mediaKind: null,
          processingStatus: null,
          userImportId: data.userImportId,
          jobId: contentSourceProcessingJobId(data.contentSourceId),
          reason: 'missing_content_source',
        }),
      );
      return;
    }

    if (!shouldClaimForProcessing(source.processingStatus)) {
      return;
    }

    const claimed = await this.deps.sources.markProcessing(source.id);
    if (!claimed) {
      return;
    }

    const imports = await this.deps.userImports.listByContentSourceId(claimed.id);
    const base = {
      contentSourceId: claimed.id,
      platform: claimed.platform,
      externalId: claimed.externalId,
      mediaKind: claimed.mediaKind,
      userImportId: data.userImportId,
      jobId: contentSourceProcessingJobId(claimed.id),
      importCount: imports.length,
    };

    emitContentSourceEvent(
      'ContentSourceProcessingStarted',
      buildContentSourceEventPayload({
        ...base,
        processingStatus: claimed.processingStatus,
      }),
    );

    let reporting: ImportProgress | undefined = ownedReporting;
    try {
      const previous = previousReporting ?? (ownedReporting ? null : await this.deps.progress?.get(claimed.id));
      // A new lease can take over a stalled job before BullMQ increments attemptsMade.
      // Only reuse a finished branch when extraction persisted its evidence first.
      const resume = previous && previous.coverage?.products !== false && previous.coverage?.places !== false
        && previous.evidenceComplete === true && previous.extractionVersion === importExtractionVersion()
        && ((previous.products === 'complete') !== (previous.places === 'complete'))
        ? previous : null;
      reporting ??= await this.deps.progress?.begin(claimed.id);
      const scoped=process.env.FIND_SCOPED_BRANCHES_ENABLED==='true';
      const scope=scoped?requestedBranches(imports):{products:true,places:true};
      const expanding=scoped && previous?.extractionVersion===importExtractionVersion() &&
        needsCoverage(scope,previous.coverage??null);
      const reuseProducts=expanding && previous?.coverage?.products && previous.products==='complete';
      const reusePlaces=expanding && previous?.coverage?.places && previous.places==='complete';
      if(scoped && reporting) await this.deps.progress?.setScope?.(claimed.id,reporting.attemptId,scope);
      const liveInterest = async () => requestedBranches(await this.deps.userImports.listByContentSourceId(claimed.id));
      const completedScope = {...scope};
      const runBranch = async (branch: 'products' | 'places', task: (importId:string) => Promise<number | void>) => {
        try {
          assertImportWorkActive();
          const eligible = scoped && scope[branch] ? (await this.deps.userImports.listByContentSourceId(claimed.id))
            .filter(row=>requestedBranches([row])[branch]) : [];
          const owner = eligible.find(row=>row.id===data.userImportId) ?? eligible[0];
          const requested = scope[branch] && (!scoped || !!owner);
          if (!requested) completedScope[branch] = previous?.extractionVersion === importExtractionVersion()
            && previous.coverage?.[branch] !== false && previous[branch] === 'complete';
          const value = requested ? await abortImportOperation(owner && owner.id!==data.userImportId
            ? withOperation({id:owner.id,kind:'find',userId:owner.userId,sourceId:claimed.id,action:'extract'},
              ()=>task(owner.id),ctx.attemptsMade)
            : task(data.userImportId)) : undefined;
          assertImportWorkActive();
          const verificationFailed = requested && branch === 'places' && this.deps.places
            && (await this.deps.places.listHypotheses(claimed.id)).some((h) => h.unresolvedReason === 'provider_failed');
          if (reporting) await this.deps.progress?.finish(claimed.id, reporting.attemptId, branch, verificationFailed ? 'failed' : 'complete');
          return value;
        } catch (err) {
          assertImportWorkActive();
          if (reporting) await this.deps.progress?.finish(claimed.id, reporting.attemptId, branch,
            branch === 'products' && ctx.attemptsMade + 1 < ctx.maxAttempts ? 'running' : 'failed');
          throw err;
        }
      };
      const settle = <T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> => promise.then(
        (value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
      let productsTask: Promise<PromiseSettledResult<number | void>> | undefined;
      let warmPhotos = false;
      let placesTail = Promise.resolve();
      let merchantBudget: (<T>(work:()=>Promise<T>)=>Promise<T>) | undefined;
      const startProducts = (rows: InsertContentSourceProductRow[], incomplete = false, youtubeRetryAt?: number, youtubeEvidenceExhausted = false) => {
        if (productsTask) return;
        productsTask = settle(runBranch('products', async branchImportId => {
          if(reuseProducts) return (await this.deps.sources.listProducts(claimed.id)).filter(p=>p.catalogProductId||p.discoveredProductId).length;
          if (!resume) {
            const previousRows=await this.deps.sources.listProducts(claimed.id);
            await this.deps.sources.replaceProducts(claimed.id, progressiveRows(previousRows,rows,claimed.title ?? undefined), true);
          }
          const count = resume?.products === 'complete'
            ? (await this.deps.sources.listProducts(claimed.id)).filter((p) => p.catalogProductId || p.discoveredProductId).length
            : await withFindBudget(async()=>{
              merchantBudget=captureFindBudget();
              return this.resolveProducts(claimed.id,branchImportId);
            });
          if (youtubeRetryAt) throw new YoutubeRateLimited(youtubeRetryAt);
          if (incomplete && youtubeEvidenceExhausted) throw new YoutubeEvidenceExhausted('No further video evidence available');
          if (incomplete) throw new Error('Product evidence enrichment could not finish');
          return count;
        }));
      };
      const onEvidence = (snapshot: VideoExtractionPortResult) => {
        assertImportWorkActive();
        if (!resume && snapshot.productsSettled) startProducts(this.videoRows(claimed, snapshot));
        if (!scope.places || reusePlaces || snapshot.finalEvidence || resume?.places === 'complete' || !snapshot.earlyPlaces?.length) return;
        placesTail = placesTail.then(async () => {
          assertImportWorkActive();
          const activeImports = await this.deps.userImports.listByContentSourceId(claimed.id);
          if (scoped && !requestedBranches(activeImports).places) return;
          await this.resolvePlaces({ mediaKind: claimed.mediaKind, contentSourceId: claimed.id,
            imports: activeImports, mentions: snapshot.earlyPlaces!, provisional: true });
          if (!this.deps.enrichPlacePhoto && snapshot.placesSettled && reporting && this.deps.places) {
            const hypotheses = await this.deps.places.listHypotheses(claimed.id);
            const resolvedKeys = new Set(hypotheses.filter((h) => h.placeId).map((h) => h.hypothesisKey));
            if (snapshot.earlyPlaces!.every((p) => resolvedKeys.has(placeHypothesisKey({ extractedName: p.name, ...p })))) {
              await this.deps.progress?.finish(claimed.id, reporting.attemptId, 'places', 'complete');
            }
          }
        }).catch((err) => {
          // Final evidence retries persistence (using memoized provider results).
          // No detached rejection, and cancelled scopes cannot publish late writes.
          logger.warn({ err, contentSourceId: claimed.id }, 'place.early_resolution.failed');
        });
      };
      const requestVisualRecovery = async () => {
        if (!this.deps.claimVisualRecovery || !reporting || !productsTask || resume || ctx.attemptsMade ||
            !scope.products || data.youtubeRecovery || process.env.FIND_VISUAL_RECOVERY !== 'true' ||
            process.env.FINOPS_METERING_ENABLED !== 'true') return false;
        if ((await productsTask).status !== 'fulfilled' || !(await liveInterest()).products) return false;
        const recoveryId = await this.deps.claimVisualRecovery(claimed.id,reporting.attemptId,data.userImportId);
        return !!recoveryId;
      };
      const hypotheses = resume && this.deps.places ? await this.deps.places.listHypotheses(claimed.id) : [];
      const extracted = resume && (resume.places === 'complete' || hypotheses.length > 0) ? {
        rows: [], places: hypotheses.map((h) => ({ name: h.extractedName, category: h.category,
          locality: h.locality, city: h.city, region: h.region, country: h.country, mentionedAddress: h.mentionedAddress,
          confidence: h.confidence, evidence: h.evidence, sources: h.sources })),
      } : (claimed.mediaKind==='WEB_PAGE' && !scope.products) ? {rows:[],places:[]} : await abortImportOperation(this.extractRows(claimed, data.traceId ?? claimed.id, base, onEvidence,scope,requestVisualRecovery));
      const videoReport=extracted.videoCoverage;
      if (videoReport && reporting) await this.deps.progress?.recordVideo?.(claimed.id,reporting.attemptId,videoReport);
      if (productsTask && !resume && !reuseProducts && (!extracted.productsIncomplete || videoReport)) {
        const initial=await productsTask;
        if(initial.status==='fulfilled') {
          const previous=await this.deps.sources.listProducts(claimed.id);
          const candidates=progressiveRows(previous,extracted.rows,claimed.title ?? undefined);
          const changed=candidates.filter(row=>{
            const old=previous.find(item=>item.externalId===row.externalId);
            return !old || (row.evidence.refinedFinding===true &&
              (row.name!==old.name || row.model!==old.model || JSON.stringify(row.evidence.observation)!==JSON.stringify(old.evidence.observation)));
          });
          if(changed.length) productsTask=settle(runBranch('products', async owner=>{
            const written=await this.deps.sources.replaceProducts(claimed.id,changed,true);
            return (merchantBudget??withFindBudget)(()=>this.resolveProducts(claimed.id,owner,written.map(p=>p.id)));
          }));
        }
      }
      if (reporting && (!videoReport || complete(videoReport)) && !extracted.productsIncomplete && !extracted.youtubeEvidenceExhausted) await this.deps.progress?.completeEvidence?.(claimed.id, reporting.attemptId);
      startProducts(extracted.rows, extracted.productsIncomplete, extracted.youtubeRetryAt, extracted.youtubeEvidenceExhausted);
      const placesTask = settle(runBranch('places', async () => {
        await placesTail;
        if (extracted.youtubeEvidenceExhausted && !scope.products && !reusePlaces && !extracted.places.length)
          throw new YoutubeEvidenceExhausted('No further video evidence available');
        try {
          if (!reusePlaces && resume?.places !== 'complete') await this.resolvePlaces({ mediaKind: claimed.mediaKind, contentSourceId: claimed.id,
            imports: await this.deps.userImports.listByContentSourceId(claimed.id), mentions: extracted.places });
        } catch (err) {
          assertImportWorkActive();
          await this.saveUnresolvedPlaceLeadsFallback({ contentSourceId: claimed.id,
            imports: await this.deps.userImports.listByContentSourceId(claimed.id), mentions: extracted.places });
          throw err;
        }
        if (this.deps.places) for (const row of await this.deps.userImports.listByContentSourceId(claimed.id)) {
          try { await syncImportPlaces(this.deps.places, { ...row, contentSourceId: claimed.id }); }
          catch {
            assertImportWorkActive();
            logger.warn({ userImportId: row.id }, 'place.stash_sync.deferred');
          }
        }
        warmPhotos = true;
      }));
      const [placeOutcome, productOutcome] = await Promise.all([placesTask, productsTask!]);
      if (scoped && reporting && (completedScope.products !== scope.products || completedScope.places !== scope.places))
        await this.deps.progress?.setScope?.(claimed.id, reporting.attemptId, completedScope);
      if (extracted.youtubeRetryAt && !scope.products && completedScope.places) throw new YoutubeRateLimited(extracted.youtubeRetryAt);
      if (placeOutcome.status === 'rejected') {
        if (placeOutcome.reason instanceof YoutubeEvidenceExhausted) throw placeOutcome.reason;
        logger.warn({ err: placeOutcome.reason, contentSourceId: claimed.id }, 'place.lead.persist_failed');
      }

      if (productOutcome.status === 'rejected') {
        throw productOutcome.reason;
      }

      const attachedCount = typeof productOutcome.value === 'number' ? productOutcome.value : 0;
      if (scope.products && this.deps.resolution && (await liveInterest()).products) {
        const products = await this.deps.sources.listProducts(claimed.id);
        if (videoReport) {
          const present = products.filter(p => /^https?:\/\//i.test(p.image ?? '')).length;
          await localEvent('find_video_photos', { products: products.length, photos_present: present,
            photos_missing: products.length - present });
        }
        if (products.some(p => (p.catalogProductId || p.discoveredProductId) && !/^https?:\/\//i.test(p.image ?? ''))) {
          if (reporting) await this.deps.progress?.finish(claimed.id, reporting.attemptId, 'products', 'failed');
          // Keep the card and allow explicit retry without replaying a paid extraction automatically.
          throw new ContentSourceTerminalError('exact_product_photo_unavailable', 'exact_product_photo_unavailable');
        }
      }
      if (videoReport && !complete(videoReport) && reporting) {
        // Preserve every success and enable explicit recovery of incomplete branches.
        const sharedIncomplete = !complete({ ...videoReport, truncated: false });
        for (const branch of ['products', 'places'] as const) {
          const reused = branch === 'products' ? reuseProducts : reusePlaces;
          const missing = videoReport.satisfied ? !videoReport.satisfied[branch] ||
            (branch==='products' && videoReport.truncated) : sharedIncomplete || branch==='products';
          if (completedScope[branch] && !reused && missing)
            await this.deps.progress?.finish(claimed.id, reporting.attemptId, branch, 'failed');
        }
      }
      const ready = await this.deps.sources.markReady(claimed.id, {
        lastProcessedAt: this.now().toISOString(),
        candidateCount: attachedCount,
      });

      const {places,enrichPlacePhoto} = this.deps;
      if (ready && warmPhotos && places && enrichPlacePhoto) {
        warmVenuePhotos(claimed.id,async()=>{
          if (scoped && !(await liveInterest()).places) return;
          const rows=await places.listHypotheses(claimed.id);
          const ids=new Set(rows.filter(h=>!h.retiredAt && h.resolutionState==='resolved').map(h=>h.placeId));
          for (const id of ids) {
            if (!id) continue;
            try { await enrichPlacePhoto(id); }
            catch { logger.warn({placeId:id},'place.photo.enrichment_failed'); }
          }
        });
      }

      emitContentSourceEvent(
        'ContentSourceProcessingCompleted',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: ready?.processingStatus ?? 'READY',
          candidateCount: attachedCount,
          durationMs: Date.now() - started.getTime(),
        }),
      );
    } catch (err) {
      const work = importWorkContext.getStore();
      if (work && this.deps.progress?.isCurrent && !(await importWorkContext.exit(() =>
        this.deps.progress!.isCurrent!(claimed.id, work.attemptId)))) throw new StaleImportWorkError();
      const finalize = async () => {
        // A completed useful branch is durable success. Optional failures remain
        // visible/manual-retryable, but must not rerun a successful Find automatically.
        const latestProgress = await this.deps.progress?.get(claimed.id);
        let optionalFailure = false;
        if (!(err instanceof ContentSourceTerminalError) && latestProgress) {
          try {
            const persisted = await this.deps.sources.listProducts(claimed.id);
            optionalFailure = (latestProgress.products !== 'complete' || latestProgress.places !== 'complete') && persisted.some(p=>!p.catalogProductId&&!p.discoveredProductId&&p.evidence.discoveryEligible===true);
            optionalFailure ||= latestProgress.products === 'complete' && latestProgress.places !== 'complete' &&
              persisted.some(p=>p.catalogProductId || p.discoveredProductId);
            if (!optionalFailure && latestProgress.places === 'complete' && latestProgress.products !== 'complete' && this.deps.places && imports.length) {
              optionalFailure = (await Promise.all(imports.map(i=>this.deps.places!.countByUserImport(i.id)))).every(count=>count>0);
            }
            if (optionalFailure && this.deps.hasPersistedResults) optionalFailure = await this.deps.hasPersistedResults(imports);
          } catch { optionalFailure = false; /* An uncertain persistence read preserves the normal retry policy. */ }
        }
        // Leave the source claimable while the same durable job waits. Persisted
        // title findings remain accessible, with evidenceComplete still false.
        if (err instanceof YoutubeRateLimited && !data.youtubeRecovery) throw err;
        if (reporting) {
          const latest = await this.deps.progress?.get(claimed.id);
          const status = !optionalFailure && !(err instanceof YoutubeEvidenceExhausted) && !(err instanceof YoutubeRateLimited) && !(err instanceof ContentSourceTerminalError) && ctx.attemptsMade + 1 < ctx.maxAttempts ? 'running' : 'failed';
          await Promise.all((['products', 'places'] as const).map((branch) => latest?.[branch] === 'complete' || latest?.coverage?.[branch]===false
            ? Promise.resolve() : this.deps.progress?.finish(claimed.id, reporting!.attemptId, branch, status)));
        }
        await this.handleFailure(claimed, ctx, err, started, base, optionalFailure);
      };
      if (work?.signal.aborted) {
        await importWorkContext.run({ ...work, signal: AbortSignal.timeout(10_000) }, finalize);
      } else await finalize();
    }
  }

  private async resolvePlaces(input: {
    provisional?: boolean;
    mediaKind: string;
    contentSourceId: string;
    imports: Array<{ id: string; userId: string;interestNote?:string|null;interestKind?:import('../../user-import/share/contracts').ShareIntent['kind'] }>;
    mentions: ExtractedPlaceMention[];
  }): Promise<void> {
    if (!['VIDEO','IMAGE'].includes(input.mediaKind) || (!this.deps.placeResolver && !this.deps.places)) return;
    if (this.deps.placeResolver) {
      const saved = await this.deps.placeResolver.resolveMentions({
        contentSourceId: input.contentSourceId,
        imports: input.imports.filter(row=>row.interestKind!=='product' && !row.interestNote),
        mentions: input.mentions,
        provisional: input.provisional,
      });
      logger.info(
        {
          contentSourceId: input.contentSourceId,
          kept: saved.kept,
          discarded: saved.discarded,
          leads: saved.leads,
          resolved: saved.resolved,
        },
        'place.resolution.completed',
      );
      return;
    }
    if (!this.deps.places || input.provisional) return;
    const saved = await persistUnresolvedPlaceLeads({
      repository: this.deps.places,
      contentSourceId: input.contentSourceId,
      imports: input.imports.filter(row=>row.interestKind!=='product' && !row.interestNote),
      mentions: input.mentions,
    });
    logger.info(
      {
        contentSourceId: input.contentSourceId,
        kept: saved.kept,
        discarded: saved.discarded,
        leads: saved.leads,
      },
      'place.lead.persisted',
    );
  }

  private async saveUnresolvedPlaceLeadsFallback(input: {
    contentSourceId: string;
    imports: Array<{ id: string; userId: string;interestNote?:string|null;interestKind?:import('../../user-import/share/contracts').ShareIntent['kind'] }>;
    mentions: ExtractedPlaceMention[];
  }): Promise<void> {
    if (!this.deps.places) return;
    try {
      const saved = await persistUnresolvedPlaceLeads({
        repository: this.deps.places,
        contentSourceId: input.contentSourceId,
        imports: input.imports.filter(row=>row.interestKind!=='product' && !row.interestNote),
        mentions: input.mentions,
      });
      logger.info(
        {
          contentSourceId: input.contentSourceId,
          kept: saved.kept,
          discarded: saved.discarded,
          leads: saved.leads,
        },
        'place.lead.persisted',
      );
    } catch (err) {
      logger.warn(
        { err, contentSourceId: input.contentSourceId },
        'place.lead.persist_failed',
      );
    }
  }

  private async resolveProducts(contentSourceId: string, userImportId?: string, productIds?:readonly string[]): Promise<number> {
    if (!this.deps.resolution) return 0;
    const attached = await this.deps.resolution.resolveAndFanOut(contentSourceId, userImportId, productIds, true);
    return Number.isInteger(attached) ? attached : 0;
  }

  private videoRows(source: ContentSourceRecord, extracted: VideoExtractionPortResult): InsertContentSourceProductRow[] {
    return mapExtractedProducts({ contentSourceId: source.id,
      products: limitProductsForUserImport(dropProductsMatchingKeptPlaces(extracted.products, extracted.places ?? []), extracted.coverage ? videoLimit : getPipelineConfig().maxProductsPerImport),
      extractionMethod: extracted.extractionMethod,
      processorVersion: this.deps.processorVersion ?? `${CONTENT_SOURCE_PROCESSOR_VERSION}/${getPipelineConfig().pipelineVersion}`,
      sourceMetadata: { ...(extracted.coverage && {videoVersion:'v2'}), finalStage: extracted.finalStage, cacheHit: extracted.cacheHit, canonicalUrl: source.canonicalUrl,
        platform: source.platform, externalId: source.externalId },
    });
  }

  private async extractRows(
    source: ContentSourceRecord,
    traceId: string,
    base: {
      contentSourceId: string;
      platform: ContentSourceRecord['platform'];
      externalId: string;
      mediaKind: string;
      userImportId: string;
      jobId: string;
      importCount: number;
    },
    onEvidence?: (snapshot: VideoExtractionPortResult) => void,
    branches?:import('../../user-import/share/branchScope').BranchScope,
    requestVisualRecovery?: () => Promise<boolean>,
  ): Promise<{ videoCoverage?:VideoCoverage; rows: InsertContentSourceProductRow[]; places: ExtractedPlaceMention[]; productsIncomplete?: boolean; youtubeRetryAt?: number; youtubeEvidenceExhausted?: boolean }> {
    const processorVersion =
      this.deps.processorVersion ??
      `${CONTENT_SOURCE_PROCESSOR_VERSION}/${getPipelineConfig().pipelineVersion}`;

    if (source.mediaKind === 'VIDEO' || source.mediaKind === 'IMAGE') {
      const adapter=source.mediaKind==='IMAGE'?this.deps.image:this.deps.video;
      if(!adapter)throw new Error('Image extraction adapter unavailable');
      const extracted = await adapter.extract({ contentSource: source, traceId, onEvidence,branches,requestVisualRecovery });
      emitContentSourceEvent(
        extracted.cacheHit ? 'ContentSourceExtractionCacheHit' : 'ContentSourceExtractionCacheMiss',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'PROCESSING',
          cacheHit: extracted.cacheHit,
          extractionMethod: extracted.extractionMethod,
        }),
      );
      // Display metadata is already obtained by the shared extractor/cache. No
      // provider work, changes to evidence, or writes on the Places GET path.
      const title = extracted.metadata?.title?.trim();
      let thumbnail: string | undefined;
      if (extracted.metadata?.thumbnailUrl) {
        try {
          const url = new URL(extracted.metadata.thumbnailUrl.trim());
          if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) thumbnail = url.href;
        } catch { /* Missing/invalid metadata is not an extraction failure. */ }
      }
      if ((!source.title && title) || (!source.thumbnailUrl && thumbnail)) {
        assertImportWorkActive();
        try {
          await this.deps.sources.patchDisplay(source.id, {
            ...(!source.title && title ? { title } : {}),
            ...(!source.thumbnailUrl && thumbnail ? { thumbnailUrl: thumbnail } : {}),
          });
        } catch (err) {
          assertImportWorkActive();
          logger.warn({ err, contentSourceId: source.id }, 'content_source.display_metadata.failed');
        }
      }
      const products = dropProductsMatchingKeptPlaces(extracted.products, extracted.places ?? []);
      emitContentSourceEvent(
        'ContentSourceExtractionCompleted',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'PROCESSING',
          cacheHit: extracted.cacheHit,
          extractionMethod: extracted.extractionMethod,
          reason: extracted.finalStage,
        }),
      );
      emitContentSourceEvent(
        'ContentSourceCandidatesDetected',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'PROCESSING',
          cacheHit: extracted.cacheHit,
          extractionMethod: extracted.extractionMethod,
          candidateCount: products.length,
        }),
      );
      return {
        videoCoverage:extracted.coverage, rows: this.videoRows(source, extracted), productsIncomplete: extracted.productsIncomplete, youtubeRetryAt: extracted.youtubeRetryAt, youtubeEvidenceExhausted: extracted.youtubeEvidenceExhausted,
        places: extracted.places ?? [],
      };
    }

    if (source.mediaKind === 'WEB_PAGE') {
      const enriched = await this.deps.web.enrich({ contentSource: source, traceId });
      emitContentSourceEvent(
        'ContentSourceExtractionCompleted',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'PROCESSING',
          extractionMethod: 'merchant_enrichment',
        }),
      );
      const products = enriched.candidate
        ? [
            {
              name: enriched.candidate.name,
              brand: enriched.candidate.brand,
              category: enriched.candidate.category,
              price: enriched.candidate.price,
              currency: enriched.candidate.currency,
              image: enriched.candidate.image,
              merchantUrl: enriched.candidate.merchantUrl,
              evidence: enriched.candidate.evidence,
              externalId: source.externalId,
              sortOrder: 1,
            },
          ]
        : [];
      emitContentSourceEvent(
        'ContentSourceCandidatesDetected',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'PROCESSING',
          candidateCount: products.length,
          extractionMethod: 'merchant_enrichment',
        }),
      );
      return {
        rows: mapExtractedProducts({
          contentSourceId: source.id,
          products: limitProductsForUserImport(products, getPipelineConfig().maxProductsPerImport),
          extractionMethod: 'merchant_enrichment',
          processorVersion,
          sourceMetadata: {
            canonicalUrl: source.canonicalUrl,
            platform: source.platform,
            externalId: source.externalId,
          },
        }),
        places: [],
      };
    }

    throw new ContentSourceTerminalError(
      'Content source has an unsupported media kind',
      'MALFORMED_IDENTITY',
    );
  }

  private async handleFailure(
    source: ContentSourceRecord,
    ctx: ContentSourceProcessContext,
    err: unknown,
    started: Date,
    base: {
      contentSourceId: string;
      platform: ContentSourceRecord['platform'];
      externalId: string;
      mediaKind: string;
      userImportId: string;
      jobId: string;
      importCount: number;
    },
    optionalFailure = false,
  ): Promise<void> {
    const message = err instanceof ContentSourceTerminalError && err.code === 'exact_product_photo_unavailable' ? err.code : privateImageContext.getStore() ? 'Private image processing failed' : err instanceof Error ? err.message.slice(0, 200) : 'processing_failed';
    if (optionalFailure) {
      const products = await this.deps.sources.listProducts(source.id);
      const candidateCount = products.filter(p=>p.catalogProductId || p.discoveredProductId).length;
      await this.deps.sources.markReady(source.id,{lastProcessedAt:this.now().toISOString(),candidateCount});
      logger.warn({contentSourceId:source.id,reason:message},'content_source.optional_branch_failed');
      emitContentSourceEvent('ContentSourceProcessingCompleted',buildContentSourceEventPayload({
        ...base,processingStatus:'READY',candidateCount,durationMs:Date.now()-started.getTime(),reason:'optional_branch_failed'}));
      return;
    }
    const terminal = err instanceof YoutubeEvidenceExhausted || err instanceof ContentSourceTerminalError || err instanceof YoutubeRateLimited;
    const lastAttempt = ctx.attemptsMade + 1 >= ctx.maxAttempts;
    const durationMs = Date.now() - started.getTime();

    if (terminal || lastAttempt) {
      await this.deps.sources.markFailed(source.id, {
        lastProcessedAt: this.now().toISOString(),
        reason: message,
      });
      emitContentSourceEvent(
        'ContentSourceProcessingTerminalFailure',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'FAILED',
          reason: message,
          durationMs,
          retryable: false,
        }),
      );
      emitContentSourceEvent(
        'ContentSourceProcessingFailed',
        buildContentSourceEventPayload({
          ...base,
          processingStatus: 'FAILED',
          reason: message,
          durationMs,
          retryable: false,
        }),
      );
      if (!terminal) throw err;
      return;
    }

    emitContentSourceEvent(
      'ContentSourceProcessingRetryableFailure',
      buildContentSourceEventPayload({
        ...base,
        processingStatus: 'PROCESSING',
        reason: message,
        durationMs,
        retryable: true,
      }),
    );
    throw err;
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }
}
