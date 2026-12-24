import { Platform, Share } from 'react-native';
import { sharePublicLink } from '@/src/public-stash/share';
import * as Linking from 'expo-linking';

import { recordCollectionShare, recordCreatorShare } from '@/src/services/engagementApi';
import { collectionPath, creatorPath, collectionShareUrl } from '@/src/services/sharePaths';

export { collectionPath, creatorPath };

export function buildCollectionShareUrl(id: string) {
  const https = collectionShareUrl(id);
  if (Platform.OS !== 'web' && process.env.EXPO_PUBLIC_COLLECTION_SHARING_ENABLED !== 'true') {
    return Linking.createURL(collectionPath(id));
  }
  return https;
}

export function buildCreatorShareUrl(username: string): string {
  return `https://mystash.in${creatorPath(username)}`;
}

/**
 * Opens the share sheet. Android reports intent, not delivery (`sharedAction`), records
 * Engagement `share` (not dismissed sheet / button-only).
 */
export async function shareCollection(input: {
  collectionId: string;
  onCopied?: () => void;
  title?: string | null;
  creatorId?: string | null;
  surface?: string | null;
}): Promise<boolean> {
  const title = input.title?.trim() || 'Collection on Mystash';
  const url = buildCollectionShareUrl(input.collectionId);
  let outcome;
  try {
    outcome = await sharePublicLink(url, title);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return false;
    throw error;
  }
  if (outcome === 'cancelled') return false;
  if (outcome === 'copied') input.onCopied?.();
  try {
    await recordCollectionShare({
      collectionId: input.collectionId,
      creatorId: input.creatorId,
      surface: outcome === 'copied' ? 'collection_copy' : input.surface ?? 'native_share',
    });
    return true;
  } catch {
    // Share already completed for the user; analytics must not fail the UX.
    return true;
  }
}

/**
 * Native share for `/creator/[username]`. Records Engagement creator `share`
 * only when the OS reports `sharedAction`.
 */
export async function shareCreatorProfile(input: {
  username: string;
  displayName?: string | null;
  creatorId: string;
  surface?: string | null;
}): Promise<void> {
  const handle = input.username.trim().replace(/^@/, '');
  const url = buildCreatorShareUrl(handle);
  const title = input.displayName?.trim() || `@${handle}`;
  const result = await Share.share({
    message: Platform.OS === 'ios' ? `${title} on Mystash` : `${title} on Mystash\n${url}`,
    ...(Platform.OS === 'ios' ? {url} : {}),
    title: `${title} on Mystash`,
  });
  if (result.action !== Share.sharedAction) return;
  try {
    await recordCreatorShare({
      creatorId: input.creatorId,
      surface: input.surface ?? 'creator_profile',
    });
  } catch {
    // Share already completed for the user; analytics must not fail the UX.
  }
}
