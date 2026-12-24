import type { Collection, CollectionStatus, CollectionVisibility, ModerationState } from './types';

export type EligibilityFlags = {
  feedEligible: boolean;
  searchEligible: boolean;
  recsEligible: boolean;
};

export function deriveEligibility(input: {
  status: CollectionStatus;
  visibility: CollectionVisibility;
  moderationState: ModerationState;
  deletedAt: string | null;
  primaryMediaId?: string | null;
  qualityScore?: number | null;
}): EligibilityFlags {
  const publiclyAddressable =
    input.status === 'published' &&
    input.visibility === 'public' &&
    input.moderationState === 'clear' &&
    !input.deletedAt;

  const qualityOk =
    input.qualityScore == null || Number.isFinite(input.qualityScore);

  return {
    feedEligible: publiclyAddressable && Boolean(input.primaryMediaId),
    searchEligible: publiclyAddressable,
    recsEligible: publiclyAddressable && qualityOk,
  };
}

export function applyEligibilityToCollection(
  collection: Partial<Pick<Collection, 'primaryMediaId'>> & Pick<
    Collection,
    'status' | 'visibility' | 'moderationState' | 'deletedAt' | 'qualityScore'
  >,
): EligibilityFlags {
  return deriveEligibility(collection);
}
