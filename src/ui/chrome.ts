import { ICON } from '../theme/controls';
import { BAG_COPY } from '@/src/ui/contracts';

export type TopBarMode = 'immersive' | 'page';

/**
 * Canonical footer destinations (user-facing labels).
 * The root entry opens Find; Watch has its own feed route.
 */
export const APP_TAB_ITEMS = [
  { name: 'watch', title: 'Watch', icon: 'play-outline', activeIcon: 'play' },
  { name: 'search', title: 'Explore', icon: 'search-outline', activeIcon: 'search' },
  { name: 'find', title: 'Find', icon: 'sparkles-outline', activeIcon: 'sparkles' },
  { name: 'stash', title: 'Stash', icon: 'bag-handle-outline', activeIcon: 'bag-handle' },
  { name: 'profile', title: 'Profile', icon: 'person-outline', activeIcon: 'person' },
] as const;

/** Refined outline icon size for the footer (not oversized). */
export const APP_TAB_ICON_SIZE = ICON.navigation;

/**
 * Routes whose tab bar sits on the Watch feed and stays solid black.
 * The tab bar itself is never forked — only its surface variant changes.
 */
export function isImmersiveTabRoute(pathname: string | null | undefined): boolean {
  const path = pathname?.trim();
  if (!path) return false;
  return path === '/watch' || path === '/(tabs)/watch';
}

/**
 * Badge count for the Stash tab icon.
 * Unsigned users never see a count (cart may still exist internally).
 */
export function bagBadgeCount(signedIn: boolean, itemCount: number): number {
  if (!signedIn || itemCount <= 0) return 0;
  return itemCount;
}

export function bagButtonAccessibilityLabel(badgeCount: number): string {
  if (badgeCount <= 0) return BAG_COPY.view;
  return `${BAG_COPY.noun}, ${badgeCount} items`;
}

/** TopBar title on /cart — count lives in the editorial Stash header. */
export function bagScreenTitle(_itemCount?: number): string {
  return BAG_COPY.yourStash;
}

export function formatBagBadgeText(badgeCount: number): string {
  if (badgeCount <= 0) return '';
  return badgeCount > 99 ? '99+' : String(badgeCount);
}
