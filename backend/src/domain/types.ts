/** Domain types for progressive multimodal ingest (provider-agnostic). */

export type EvidenceSource =
  | 'VISION'
  | 'OCR'
  | 'LOGO'
  | 'SCENE'
  | 'TRANSCRIPT'
  | 'METADATA';

export type BBox = { x: number; y: number; w: number; h: number };

export type CaptionSource = { language?: string; kind: 'automatic' | 'standard'; provider: 'timedtext' | 'player_track' | 'whisper' };
export type CaptionCue = { startMs: number; endMs?: number; text: string };

export type DetectedObject = {
  identifierRecovery?: boolean;
  objectId?: string;
  label: string;
  confidence: number;
  bbox?: BBox;
  frameIndex: number;
  timestampMs: number;
  attributes?: {
    [attribute:string]:string|string[]|undefined;
    productType?:string; subcategory?:string; flavour?:string; net_quantity?:string; pack_count?:string; product_form?:string; capacity?:string; concentration?:string; voltage?:string; dimensions?:string;
    colour?: string; material?: string; fit?: string; style?: string;
    brandText?: string; visibleIdentifier?: string;
    uncertainty?: string[];
  };
};

export type DetectedLogo = {
  objectId?: string;
  description: string;
  confidence: number;
  frameIndex: number;
  timestampMs: number;
};

export type SceneInfo = {
  label: string;
  confidence: number;
  environment?: string;
};

export type ActivityInfo = {
  label: string;
  confidence: number;
};

export type OcrLine = {
  objectId?: string;
  decodedGtin?: string;
  text: string;
  confidence: number;
  frameIndex: number;
  timestampMs: number;
};

export type FrameRef = {
  index: number;
  timestampMs: number;
  storagePath: string;
  localPath?: string;
  base64Jpeg?: string;
};

export type MediaUnderstandingResult = {
  objects: DetectedObject[];
  logos: DetectedLogo[];
  scene: SceneInfo;
  activities: ActivityInfo[];
  ocr: OcrLine[];
  frames: FrameRef[];
  providerMeta: {
    failed?: string[];
    calls?: (ProviderCallMeta & { modality: string; frameCount: number })[];
    vision?: string;
    ocr?: string;
    logo?: string;
    scene?: string;
  };
};

export type MultimodalContext = {
  platform: string;
  externalVideoId: string;
  sourceUrl: string;
  metadata: {
    title?: string;
    description?: string;
    creator?: string;
    hashtags?: string[];
    thumbnailUrl?: string | null;
  };
  transcript: {
    cues?: CaptionCue[];
    source?: CaptionSource;
    text: string;
    length: number;
    available: boolean;
  };
  media: MediaUnderstandingResult | null;
  frames: Array<{ index: number; timestampMs: number; storagePath?: string }>;
  pipelineVersion: string;
  providerVersion: string;
};

export type GeminiVisualRow = {
  kind: 'place' | 'product'; item: string; seconds: number; visibleEvidence: string;
  placeName?: string; locality?: string; styleCode?: string; spokenName?: string; spokenBrand?: string; spokenModel?: string;
  landmarkFeatures: string[]; inscription: string; inscriptionLocation: string; brand: string; model: string; colour: string; material: string
};

export type ProductEvidence = {
  objectIds?: string[];
  objectRegions?: import('../product-observation/continuity').ObjectRegion[];
  discoveryStyleCode?: string;
  discoverySpokenName?: string;
  geminiVisual?: GeminiVisualRow;
  discoveryProductType?: string;
  corroboratedVideoIdentity?: {brand:string;model:string};
  visualMerchantPolicy?: 2;
  visualLookupOnly?: boolean;
  visualBrandHint?: string;
  videoIdentityEvidence?: 'identifier_only' | 'gemini_visual';
  imageIdentityEvidence?: 'identifier_only' | 'ocr_label' | 'visible_identifier' | 'grounded_name' | 'visual_brand' | 'visual_hypothesis';
  observation?: import("./../product-observation/contract").ProductObservation;
  uncertainty?: string[];
  attributes?: { attribute: string; value: string; origin: 'observed' | 'source_text'; frameIndex?: number; timestampMs?: number }[];
  stages?: string[];
  identification?: { version: 1; kind: 'possible'; reason: string };
  rejectedHypotheses?: { reason: string; stage: string }[];
  summary: string;
  frames: Array<{
    frameIndex: number;
    timestampMs: number;
    storagePath?: string;
    visibility?: string;
  }>;
  frameCount: number;
  logoHits: string[];
  transcriptMentions: boolean;
  ocrMentions: boolean;
};

export type ProductCandidate = {
  name: string;
  category: string;
  brand: string | null;
  model: string | null;
  confidence: number;
  evidence: ProductEvidence | string;
  sources: EvidenceSource[];
  reasoning?: string;
  price?: string;
  currency?: string;
  merchantUrl?: string;
  image?: string;
  externalId?: string;
  sortOrder?: number;
  includeByDefault?: boolean;
};

export type StagePassResult = {
  pass: boolean;
  productCount: number;
  maxConfidence: number;
  reason: string;
};

export type PipelineRunStatus =
  | 'running'
  | 'ready_for_review'
  | 'review_required'
  | 'failed'
  | 'cached';

export type TokenUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /** Included in completionTokens; do not add again when comparing totals. */
  reasoningTokens?: number;
  cachedTokens?: number;
};

export type ProviderCallMeta = {
  outcome?: 'ok' | 'empty' | 'failed' | 'disabled';
  provider: string;
  model?: string;
  durationMs: number;
  tokenUsage?: TokenUsage;
  costUsd?: number;
};
