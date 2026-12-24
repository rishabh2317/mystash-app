import type { MerchantPageEvidence } from '../../pipeline/merchantPageEvidence';
/** Canonical merchant PDP metadata produced by MerchantEnrichmentService. */

export type MerchantProductMetadata = {
  title: string;
  stale?: boolean;
  pageEvidence?: MerchantPageEvidence;
  pageRead?: 'READ' | 'UNAVAILABLE' | 'NOT_ATTEMPTED';
  brand: string | null;
  /** Primary product image (OG / product / JSON-LD / Tavily). */
  image: string | null;
  /** Alias used by some callers — same as image. */
  primaryImage: string | null;
  description: string | null;
  shortDescription: string | null;
  merchant: string;
  merchantUrl: string;
  category: string | null;
  price: string | null;
  currency: string | null;
  availability: string | null;
  /** Structured specs — never flattened. */
  specifications: Record<string, string>;
  priceSource: 'merchant' | 'ai' | 'unknown' | null;
  priceLastVerifiedAt: string | null;
  extractedAt: string;
  provider: string;
  /** 0–100 completeness score. */
  metadataCompleteness: number;
  /** Page identity provenance. GPT-only pages are not User attach evidence. */
  identitySource?: 'merchant_html' | 'tavily_gpt' | 'canonical_cache' | null;
};

export type MerchantEnrichmentInput = {
  creatorLink?: boolean;
  merchantUrl: string;
  titleHint?: string | null;
  brandHint?: string | null;
  categoryHint?: string | null;
  ingestId: string;
  traceId: string;
  /** When false, a name/price/image-only canonical cache row is not treated as complete. */
  acceptPartialCache?: boolean;
};

export type MerchantEnrichmentResult =
  | { kind: 'ok'; metadata: MerchantProductMetadata }
  | { kind: 'failed'; message: string; provider: string };
