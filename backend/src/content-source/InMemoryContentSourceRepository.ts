import { storedVideoId } from './domain/identity';
import { assertImportWorkActive } from '../user-import/workContext';
import { randomUUID } from 'node:crypto';
import type { ContentSourceRepository } from './ContentSourceRepository';
import { ENQUEUEABLE_STATUSES, PROCESSING_CLAIM_STATUSES, REPROCESSABLE_STATUSES } from './domain/lifecycle';
import type {
  ContentSourceIdentity,
  ContentSourceProductRecord,
  ContentSourceRecord,
  InsertContentSourceProductRow,
  InsertContentSourceRow,
} from './domain/types';

function now(): string {
  return new Date().toISOString();
}

export class InMemoryContentSourceRepository implements ContentSourceRepository {
  sources = new Map<string, ContentSourceRecord>(); // id → record
  products = new Map<string, ContentSourceProductRecord>(); // id → record

  private byIdentity = new Map<string, string>(); // platform|externalId → id

  private key(platform: string, externalId: string): string {
    return `${platform}|${externalId}`;
  }

  async findById(id: string): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    return record ? { ...record } : null;
  }

  async findByIdentity(
    identity: Pick<ContentSourceIdentity, 'platform' | 'externalId' | 'findVersion'>,
  ): Promise<ContentSourceRecord | null> {
    const id = this.byIdentity.get(this.key(identity.platform, storedVideoId(identity)));
    if (!id) return null;
    const record = this.sources.get(id);
    return record ? { ...record } : null;
  }

  async insert(row: InsertContentSourceRow): Promise<ContentSourceRecord> {
    const key = this.key(row.platform, storedVideoId(row));
    if (this.byIdentity.has(key)) {
      const err = new Error('duplicate content source') as Error & { code?: string };
      err.code = '23505';
      throw err;
    }
    const ts = now();
    const record: ContentSourceRecord = {
      id: randomUUID(),
      platform: row.platform,
      externalId: row.externalId,
      ...(row.findVersion && {findVersion:row.findVersion}),
      canonicalUrl: row.canonicalUrl,
      mediaKind: row.mediaKind,
      processingStatus: row.processingStatus,
      pipelineVersion: row.pipelineVersion,
      queuedAt: null,
      lastProcessedAt: null,
      candidateCount: 0,
      failureReason: null,
      createdAt: ts,
      updatedAt: ts,
      schemaVersion: 1,
    };
    assertImportWorkActive();
    this.sources.set(record.id, record);
    this.byIdentity.set(key, record.id);
    return { ...record };
  }

  async patchDisplay(
    id: string,
    patch: { title?: string | null; thumbnailUrl?: string | null; publishedAt?: string | null },
  ): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    const next: ContentSourceRecord = {
      ...record,
      title: patch.title === undefined ? record.title ?? null : patch.title,
      thumbnailUrl: patch.thumbnailUrl === undefined ? record.thumbnailUrl ?? null : patch.thumbnailUrl,
      publishedAt: patch.publishedAt === undefined ? record.publishedAt ?? null : patch.publishedAt,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async markQueued(id: string, queuedAt: string): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    if (!ENQUEUEABLE_STATUSES.includes(record.processingStatus)) return null;
    const next: ContentSourceRecord = {
      ...record,
      processingStatus: 'QUEUED',
      queuedAt,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async markRequeue(id: string, queuedAt: string): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    if (!REPROCESSABLE_STATUSES.includes(record.processingStatus)) return null;
    const next: ContentSourceRecord = {
      ...record,
      processingStatus: 'QUEUED',
      queuedAt,
      failureReason: null,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async markRevertToReceived(id: string): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    if (record.processingStatus !== 'QUEUED') return null;
    const next: ContentSourceRecord = {
      ...record,
      processingStatus: 'RECEIVED',
      queuedAt: null,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async markProcessing(id: string): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    if (!PROCESSING_CLAIM_STATUSES.includes(record.processingStatus)) return null;
    const next: ContentSourceRecord = {
      ...record,
      processingStatus: 'PROCESSING',
      failureReason: null,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async markReady(
    id: string,
    params: { lastProcessedAt: string; candidateCount: number },
  ): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    if (record.processingStatus !== 'PROCESSING') return null;
    const next: ContentSourceRecord = {
      ...record,
      processingStatus: 'READY',
      lastProcessedAt: params.lastProcessedAt,
      candidateCount: params.candidateCount,
      failureReason: null,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async markFailed(
    id: string,
    params: { lastProcessedAt: string; reason: string },
  ): Promise<ContentSourceRecord | null> {
    const record = this.sources.get(id);
    if (!record) return null;
    if (record.processingStatus !== 'PROCESSING' && record.processingStatus !== 'QUEUED') {
      return null;
    }
    const next: ContentSourceRecord = {
      ...record,
      processingStatus: 'FAILED',
      lastProcessedAt: params.lastProcessedAt,
      failureReason: params.reason.slice(0, 200),
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.sources.set(id, next);
    return { ...next };
  }

  async replaceProducts(
    contentSourceId: string,
    rows: InsertContentSourceProductRow[],
    preserveExisting = false,
  ): Promise<ContentSourceProductRecord[]> {
    for (const [id, product] of [...this.products.entries()]) {
      if (!preserveExisting && product.contentSourceId === contentSourceId && !product.attachmentSource) {
        assertImportWorkActive();
    this.products.delete(id);
      }
    }
    const ts = now();
    const stored: ContentSourceProductRecord[] = [];
    for (const row of rows) {
      const previous = preserveExisting ? await this.findProductByExternalId(contentSourceId,row.externalId) : null;
      const identity=(p:InsertContentSourceProductRow)=>JSON.stringify([p.name,p.brand,p.model,p.category,p.evidence.observation]);
      const revised=!!previous && identity(previous)!==identity(row);
      if(revised) for(const key of this.offerDecisions.keys()) {
        if(key.startsWith(previous.id+'-'))this.offerDecisions.delete(key);
      }
      const record: ContentSourceProductRecord = {
        id: previous?.id ?? row.id ?? randomUUID(),
        identityRevision:(previous?.identityRevision??0)+(revised?1:0),
        evaluatedMarkets:revised?[]:previous?.evaluatedMarkets,
        contentSourceId,
        position: row.position,
        externalId: row.externalId,
        name: row.name,
        brand: row.brand,
        model: row.model,
        category: row.category,
        price: row.price,
        currency: row.currency,
        image: row.image,
        merchantUrl: row.merchantUrl,
        confidence: row.confidence,
        extractionMethod: row.extractionMethod,
        sources: [...row.sources],
        evidence: { ...row.evidence },
        processorVersion: row.processorVersion,
        catalogProductId: previous?.catalogProductId ?? row.catalogProductId ?? null,
        discoveredProductId: previous?.discoveredProductId ?? row.discoveredProductId ?? null,
        attachmentSource: previous?.attachmentSource ?? row.attachmentSource ?? null,
        createdAt: previous?.createdAt ?? row.createdAt ?? ts,
        updatedAt: row.updatedAt ?? ts,
        schemaVersion: row.schemaVersion ?? 1,
      };
      assertImportWorkActive();
    this.products.set(record.id, record);
      stored.push({ ...record, sources: [...record.sources], evidence: { ...record.evidence } });
    }
    return stored.sort((a, b) => a.position - b.position);
  }

  async findProductByExternalId(
    contentSourceId: string,
    externalId: string,
  ): Promise<ContentSourceProductRecord | null> {
    const found = [...this.products.values()].find(
      (row) => row.contentSourceId === contentSourceId && row.externalId === externalId,
    );
    return found ? { ...found, sources: [...found.sources], evidence: { ...found.evidence } } : null;
  }

  async insertProduct(row: InsertContentSourceProductRow): Promise<ContentSourceProductRecord> {
    const ts = now();
    const record: ContentSourceProductRecord = {
      id: row.id ?? randomUUID(),
      contentSourceId: row.contentSourceId,
      position: row.position,
      externalId: row.externalId,
      name: row.name,
      brand: row.brand,
      model: row.model,
      category: row.category,
      price: row.price,
      currency: row.currency,
      image: row.image,
      merchantUrl: row.merchantUrl,
      confidence: row.confidence,
      extractionMethod: row.extractionMethod,
      sources: [...row.sources],
      evidence: { ...row.evidence },
      processorVersion: row.processorVersion,
      catalogProductId: row.catalogProductId ?? null,
      discoveredProductId: row.discoveredProductId ?? null,
      attachmentSource: row.attachmentSource ?? null,
      createdAt: row.createdAt ?? ts,
      updatedAt: row.updatedAt ?? ts,
      schemaVersion: row.schemaVersion ?? 1,
    };
    assertImportWorkActive();
    this.products.set(record.id, record);
    return { ...record, sources: [...record.sources], evidence: { ...record.evidence } };
  }

  async deleteProduct(contentSourceId: string, productId: string): Promise<boolean> {
    const row = this.products.get(productId);
    if (!row || row.contentSourceId !== contentSourceId) return false;
    assertImportWorkActive();
    this.products.delete(productId);
    return true;
  }

  async listProducts(contentSourceId: string): Promise<ContentSourceProductRecord[]> {
    return [...this.products.values()]
      .filter((p) => p.contentSourceId === contentSourceId)
      .sort((a, b) => a.position - b.position)
      .map((p) => ({ ...p, sources: [...p.sources], evidence: { ...p.evidence } }));
  }

  readonly offerDecisions = new Map<string,import('../product-observation/merchantActions').FindOfferDecision>();
  async storeShoppingActions(productId:string, decision:import('../product-observation/merchantActions').FindOfferDecision,_lease?:string,revision=0):Promise<void> {
    const product=this.products.get(productId);
    if(!product || (product.identityRevision??0)!==revision)return;
    this.offerDecisions.set(productId+'-'+decision.country,decision);
    product.evaluatedMarkets=[...new Set([...(product.evaluatedMarkets??[]),decision.country])];
  }
  async bindProductResolution(
    productId: string,
    bind: {
      catalogProductId: string | null;
      discoveredProductId: string | null;
      image?: string | null;
    },
  ): Promise<ContentSourceProductRecord | null> {
    const record = this.products.get(productId);
    if (!record) return null;
    const image =
      typeof bind.image === 'string' && bind.image.startsWith('http') ? bind.image : record.image;
    const next: ContentSourceProductRecord = {
      ...record,
      catalogProductId: bind.catalogProductId,
      discoveredProductId: bind.discoveredProductId,
      image,
      updatedAt: now(),
    };
    assertImportWorkActive();
    this.products.set(productId, next);
    return { ...next, sources: [...next.sources], evidence: { ...next.evidence } };
  }

  async listBoundSourceIds(bind: {
    catalogProductId?: string | null;
    discoveredProductId?: string | null;
  }): Promise<string[]> {
    const catalogId = bind.catalogProductId?.trim() || null;
    const discoveredId = bind.discoveredProductId?.trim() || null;
    const ids = new Set<string>();
    for (const product of this.products.values()) {
      const source=this.sources.get(product.contentSourceId);
      if(!source||source.ownerId||source.mediaKind==='IMAGE')continue;
      if (catalogId && product.catalogProductId === catalogId) ids.add(product.contentSourceId);
      if (discoveredId && product.discoveredProductId === discoveredId) {
        ids.add(product.contentSourceId);
      }
    }
    return [...ids];
  }
}
