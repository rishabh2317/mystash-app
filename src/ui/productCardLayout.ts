import type { ThemeTokens } from '@/src/theme/tokens';

/** Shared Product card geometry; presentation-only, with no runtime dependencies. */
export const PRODUCT_CARD_LAYOUT = {
  collageGutter: 3,
  collectionThumbSize: 96,
  collectionRowThumb: 72,
  relatedMediaAspect: 1,
  miniMediaAspect: 1,
  standardThumb: 88,
  compactThumb: 56,
} as const;

/** Truncate visually only, preserving the full name for accessibility. */
export const CARD_NAME_PROPS = { numberOfLines: 1, ellipsizeMode: 'tail' } as const;

/** Full-width product and place media shares the card's upper corners. Only the copy is inset. */
export function gridCardLayout(tokens: ThemeTokens, compactRail = false) {
  return {
    media: { borderTopLeftRadius: tokens.radius.card, borderTopRightRadius: tokens.radius.card, overflow: 'hidden' as const },
    body: compactRail ? { paddingHorizontal: tokens.space.xs, paddingTop: tokens.space.xs, gap: 0 }
      : { paddingHorizontal: tokens.space.cardPadding, paddingTop: tokens.space.imageLabelGap, gap: tokens.space.metadataGap },
  };
}
