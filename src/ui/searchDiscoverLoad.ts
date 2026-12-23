/**
 * Search discover landing hydration — uses existing collection/creator APIs.
 * Kept separate from pure `searchDiscoverUx` so unit tests stay RN-free.
 */

import { videosToExploreCollections } from '@/src/mappers/exploreCollectionMapper';
import { DISCOVER_CREATORS_PROFILE_LIMIT, type DiscoverCreatorSuggestion } from './discoverCreators';
import { loadDiscoverCreatorSuggestions } from '../services/discoverCreatorsLoad';
import { discoverySummaries } from '../services/discoveryBatch';
import { boundedMap } from '../services/discoveryWindow';
import type { EngagementStore } from '../services/engagementStore';
import type { Video } from '@/src/mocks/videos';
import { fetchCollectionById, listCreatorProducts } from '@/src/services/collectionApi';
import { BlockedProfileError, fetchPublicCreatorByUsername, UserApiError } from '@/src/services/userApi';
import type { CollectionViewModel } from '@/src/types/collection';
import {
  buildCreatorProductShelfSeeds,
  collectRecentFeedProducts,
  productPreviewUri,
  SEARCH_DISCOVER_POSTS_LIMIT,
  type CreatorProductShelf,
  type CreatorShelfSeed,
  type SearchDiscoverLanding,
} from '@/src/ui/searchDiscoverUx';

async function hydratePostViews(
  posts: CollectionViewModel[],
  signal: AbortSignal,
): Promise<CollectionViewModel[]> {
  return boundedMap(posts, signal, async (post) => {
    try {
      const agg = await fetchCollectionById(post.collectionId, signal);
      return {
        ...post,
        title: post.title ?? agg.collection.title,
        heroThumbnailUrl: post.heroThumbnailUrl ?? agg.collection.heroThumbnailUrl,
        productCount: Math.max(post.productCount, agg.tags?.length ?? 0),
        creator: {
          ...post.creator,
          id: agg.collection.creatorId || post.creator.id,
          username: agg.collection.creatorUsername ?? post.creator.username,
          displayName: agg.collection.creatorName ?? post.creator.displayName,
          avatarUrl: agg.collection.creatorAvatar ?? post.creator.avatarUrl,
        },
        counters: {
          views: Math.max(0, Math.floor(agg.collection.viewsCount ?? 0)),
          saves: Math.max(0, Math.floor(agg.collection.savesCount ?? 0)),
        },
      };
    } catch {
      return post;
    }
  });
}

async function hydrateOneCreatorShelf(
  seed: CreatorShelfSeed,
  profile: typeof fetchPublicCreatorByUsername,
  signal: AbortSignal,
): Promise<CreatorProductShelf | null> {
  let username = seed.username;
  let creatorId = seed.creatorId;
  let displayName = seed.displayName;
  let followers = 0;
  let avatarUrl: string | null = null;
  let productCount = seed.feedProductCount;
  let previewUrls = seed.previewUrls;

  if (!username && seed.sampleCollectionId) {
    try {
      const agg = await fetchCollectionById(seed.sampleCollectionId, signal);
      username = agg.collection.creatorUsername?.trim() || username;
      creatorId = agg.collection.creatorId || creatorId;
      displayName = agg.collection.creatorName?.trim() || (username ? `@${username}` : displayName);
    } catch {
      /* keep seed */
    }
  }

  if (username) {
    try {
      const creator = await profile(username);
      username = creator.username;
      creatorId = creator.userId;
      displayName = creator.displayName?.trim() || `@${creator.username}`;
      avatarUrl = creator.avatarUrl ?? null;
      followers = Math.max(0, creator.followersCount ?? 0);
    } catch (error) {
      if (error instanceof BlockedProfileError || (error instanceof UserApiError && error.statusCode === 404))
        return null;
    }
  }

  if (creatorId) {
    try {
      const page = await listCreatorProducts(creatorId, { limit: 8, signal });
      if (page.products.length > 0) {
        // Let the collage skip duplicates and fall back to the remaining loaded photos.
        previewUrls = page.products.map((p) => productPreviewUri(p.heroImage));
        productCount = Math.max(productCount, page.products.length);
        if (page.nextCursor) {
          productCount = Math.max(productCount, seed.feedProductCount);
        }
      }
    } catch {
      /* keep feed previews */
    }
  }

  if (!username) return null;

  return {
    username,
    title: displayName.replace(/^@/, ''),
    productCount,
    previewUrls,
    followers,
    avatarUrl,
  };
}

/**
 * Build Search landing discovery shelves from the chronological Home feed,
 * hydrating collection views and creator shelves in parallel via existing APIs.
 */
export async function loadSearchDiscoverLanding(
  videos: Video[],
  discovery: {
    owner?: string;
    follows: EngagementStore | null;
    signal: AbortSignal;
    onRetryReady?: (retry: () => void) => void;
    onCreators: (items: DiscoverCreatorSuggestion[], error?: unknown) => void;
  },
): Promise<SearchDiscoverLanding> {
  const postSeeds = videosToExploreCollections(videos).slice(0, SEARCH_DISCOVER_POSTS_LIMIT);
  const shelfSeeds = buildCreatorProductShelfSeeds(videos);

  // Share in-flight public profile reads within this refresh only.
  const profiles = new Map<string, ReturnType<typeof fetchPublicCreatorByUsername>>();
  function profile(username: string) {
    const key = username.replace(/^@/, '').toLowerCase();
    const result = profiles.get(key) ?? fetchPublicCreatorByUsername(username, discovery.signal);
    profiles.set(key, result);
    return result;
  }

  const { signal, follows, owner } = discovery;
  let loadingCreators = false;
  async function loadCreators(retry = false) {
    if (loadingCreators || signal.aborted) return;
    loadingCreators = true;
    try {
      const page = await loadDiscoverCreatorSuggestions({
        follows, signal, videos, profile: retry ? undefined : profile, limit: DISCOVER_CREATORS_PROFILE_LIMIT,
      });
      if (!signal.aborted) discovery.onCreators(page.items);
    } catch (error) {
      if (!signal.aborted) discovery.onCreators([], error);
    } finally {
      loadingCreators = false;
    }
  }
  discovery.onRetryReady?.(() => void loadCreators(true));
  void loadCreators();

  const batch = await discoverySummaries(
    owner,
    postSeeds.map((post) => post.collectionId),
    shelfSeeds.flatMap((seed) => (seed.sampleCollectionId ? [seed.sampleCollectionId] : [])),
    signal,
  );
  if (batch) {
    const byId = new Map(batch.shelves.map((shelf) => [shelf.collectionId, shelf]));
    const posts = new Map(postSeeds.map((post) => [post.collectionId, post]));
    return {
      posts: batch.collections.map((row) => {
        const seed = posts.get(row.collectionId);
        return {
          ...row,
          title: seed?.title ?? row.title,
          heroThumbnailUrl: seed?.heroThumbnailUrl ?? row.heroThumbnailUrl,
        };
      }),
      productCollections: shelfSeeds.flatMap((seed) => {
        const shelf = seed.sampleCollectionId && byId.get(seed.sampleCollectionId);
        return shelf
          ? [
              {
                ...shelf,
                previewUrls: shelf.previewUrls.some(Boolean) ? shelf.previewUrls : seed.previewUrls,
              },
            ]
          : [];
      }),
      products: collectRecentFeedProducts(videos),
    };
  }

  const [posts, shelves] = await Promise.all([
    hydratePostViews(postSeeds, signal),
    boundedMap(shelfSeeds, signal, (seed) => hydrateOneCreatorShelf(seed, profile, signal)),
  ]);

  return {
    posts,
    productCollections: shelves.filter((shelf): shelf is CreatorProductShelf => shelf != null),
    products: collectRecentFeedProducts(videos),
  };
}
