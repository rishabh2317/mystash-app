import { shopColumns } from '../theme/responsive';
/** Shared Explore geometry for content, snapping and loading states. */
export const EXPLORE_ASPECT = {
  collection: 3 / 4,
  collectionResult: 0.9,
  shelf: 1.18,
  featured: 1.32,
  product: 1.1,
};

export function exploreLayout(width: number, fontScale: number) {
  // Keep the save icon, product count and Following label legible on narrow phones.
  const extra = Math.round(Math.max(0, Math.min(fontScale - 1, 0.6)) * 80);
  return {
    collection: Math.max(116, Math.min(132, Math.round(width * 0.31))) + extra,
    creator: Math.max(112, Math.min(120, Math.round(width * 0.28))) + extra,
    product: Math.max(134, Math.min(140, Math.round(width * 0.35))) + extra,
    columns: width < 340 ? 1 : shopColumns(width, fontScale),
  };
}
