import {extractYouTubeVideoId} from '../utils/videoUtils';
import type { FindItem, FindSourceSummary } from '@/src/services/findClient';

/** The saved history endpoint supplies the original source thumbnail and saved counts in one page. */
export type SavedSourceTile = FindSourceSummary & {thumbnailUrl?: string | null};
export function savedFindSource(item: FindItem): SavedSourceTile {
  return {
    id: item.id, createdAt: item.createdAt, title: item.title, sourceType: item.sourceType,
    savedProducts: item.outcome.savedProducts, savedPlaces: item.outcome.savedPlaces,
    youtubeId: item.sourceType === 'youtube' && item.sourceUrl ? extractYouTubeVideoId(item.sourceUrl) : null,
    merchantProviders: item.merchantProviders, images: [], thumbnailUrl: item.thumbnailUrl,
  };
}
