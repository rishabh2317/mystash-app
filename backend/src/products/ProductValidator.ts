import {observationFromEvidence} from '../product-observation/contract';
import { createHash } from 'node:crypto';
import { getPipelineConfig } from '../config/pipelineConfig';
import type { EvidenceSource, ProductCandidate, ProductEvidence } from '../domain/types';
import { resolvePersistableCategory } from '../product-intelligence/domain/categoryTaxonomy';

function normalizeName(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

function asEvidence(e: ProductCandidate['evidence'], preserveFind = false): ProductEvidence {
  if (typeof e === 'string') {
    return {
      summary: e,
      frames: [],
      frameCount: 0,
      logoHits: [],
      transcriptMentions: false,
      ocrMentions: false,
    };
  }
  return {
    ...(observationFromEvidence(e) ? {observation:observationFromEvidence(e)!} : {}),
    ...(preserveFind && e?.uncertainty ? { uncertainty: e.uncertainty } : {}),
    ...(preserveFind && e?.attributes ? { attributes: e.attributes } : {}),
    ...(preserveFind && e?.videoIdentityEvidence ? { videoIdentityEvidence:e.videoIdentityEvidence } : {}),
    ...(preserveFind && e?.objectRegions ? {objectRegions:e.objectRegions} : {}),
    ...(preserveFind && e?.objectIds ? { objectIds:e.objectIds } : {}),
    ...(preserveFind && e?.stages ? { stages: e.stages } : {}),
    ...(preserveFind && e?.identification ? { identification: e.identification } : {}),
    ...(preserveFind && e?.rejectedHypotheses ? { rejectedHypotheses: e.rejectedHypotheses } : {}),
    summary: e?.summary ?? '',
    frames: Array.isArray(e?.frames) ? e.frames : [],
    frameCount: typeof e?.frameCount === 'number' ? e.frameCount : e?.frames?.length ?? 0,
    logoHits: Array.isArray(e?.logoHits) ? e.logoHits : [],
    transcriptMentions: !!e?.transcriptMentions,
    ocrMentions: !!e?.ocrMentions,
  };
}

/** Deterministic post-reasoner cleanup — no LLM. */
export class ProductValidator {
  validate(raw: ProductCandidate[], options?: {
    distinguishModels?: boolean;
    groundImageIdentity?: (product: ProductCandidate) => ProductEvidence['imageIdentityEvidence'];
  }): ProductCandidate[] {
    const cfg = getPipelineConfig();
    const out: ProductCandidate[] = [];
    const seen = new Set<string>();

    for (const p of raw) {
      if (!p || typeof p.name !== 'string') continue;
      const name = p.name.trim();
      if (name.length < 2) continue;

      let confidence = Number(p.confidence);
      if (!Number.isFinite(confidence)) continue;
      confidence = Math.max(0, Math.min(1, confidence));
      if (confidence < cfg.reviewMinConfidence) continue;

      const mapped = resolvePersistableCategory(p.category);
      let category = mapped ?? 'unknown';
      if (!cfg.categoryAllowlist.has(category)) category = 'unknown';

      let brand = p.brand == null || p.brand === '' ? null : String(p.brand).trim();
      const sources = Array.isArray(p.sources)
        ? (p.sources.filter(Boolean) as EvidenceSource[])
        : [];
      const evidence = asEvidence(p.evidence, options?.distinguishModels);
      const imageIdentityEvidence = options?.groundImageIdentity?.(p);
      if (imageIdentityEvidence) evidence.imageIdentityEvidence = imageIdentityEvidence;
      const hasLogo = sources.includes('LOGO') || evidence.logoHits.length > 0;
      if (brand && !imageIdentityEvidence && !hasLogo && sources.includes('VISION') && !sources.includes('OCR')) {
        // Prefer null brand when only weak visual inference and no logo evidence
        if (confidence < cfg.autoApproveConfidence) brand = null;
      }

      const key = `${normalizeName(name)}|${(brand ?? '').toLowerCase()}|${p.model ?? ''}|${JSON.stringify(observationFromEvidence(evidence)?.attributes ?? [])}`;
      const identityKey = options?.distinguishModels
        ? JSON.stringify([normalizeName(name), brand, p.model, evidence.objectRegions, evidence.observation?.identifiers,
            evidence.observation?.attributes.filter(a => a.scope === 'identity').map(a => [a.attribute,a.value]).sort()])
        : key;
      if (seen.has(identityKey)) continue;
      seen.add(identityKey);

      const externalId =
        p.externalId ??
        `p_${createHash('sha256').update(options?.distinguishModels ? identityKey : `${name}:${brand ?? ''}:${category}`).digest('hex').slice(0, 20)}`;

      out.push({
        ...p,
        name,
        category,
        brand,
        model: p.model == null || p.model === '' ? null : String(p.model).trim(),
        confidence,
        sources,
        evidence,
        externalId,
        includeByDefault: confidence >= cfg.autoApproveConfidence,
        merchantUrl: p.merchantUrl?.startsWith('http') ? p.merchantUrl : undefined,
        price: p.price && /\d/.test(p.price) ? p.price : '—',
        currency: p.currency ?? 'USD',
      });

      if (!options?.distinguishModels && out.length >= cfg.maxProductsPerIngest) break;
    }

    return out;
  }
}
