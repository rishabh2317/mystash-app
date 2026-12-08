import { needsCoverage, requestedBranches } from '../user-import/share/branchScope';
import { SupabaseImportProgressRepository } from '../user-import/ImportProgressRepository';
import { SupabaseUserImportRepository } from '../user-import/SupabaseUserImportRepository';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ContentSourceService } from './ContentSourceService';
import { enqueueContentSourceProcessing } from './jobs/contentSourceQueue';
import { SupabaseContentSourceRepository } from './SupabaseContentSourceRepository';
import type { ContentProcessingQueuePort } from './ports';

export function createContentProcessingQueuePort(): ContentProcessingQueuePort {
  return { enqueue: (data) => enqueueContentSourceProcessing(data) };
}

export function createContentSourceService(
  admin: SupabaseClient,
  queue: ContentProcessingQueuePort = createContentProcessingQueuePort(),
): ContentSourceService {
  return new ContentSourceService(new SupabaseContentSourceRepository(admin), queue, async(sourceId,importId)=>{
    if(process.env.FIND_SCOPED_BRANCHES_ENABLED!=='true') return false;
    const [row,progress]=await Promise.all([new SupabaseUserImportRepository(admin).findById(importId),
      new SupabaseImportProgressRepository(admin).get(sourceId)]);
    return !!row && row.contentSourceId===sourceId && needsCoverage(requestedBranches([row]),progress?.coverage??null);
  });
}

export { ContentSourceService, ContentSourceServiceError } from './ContentSourceService';
export { InMemoryContentSourceRepository } from './InMemoryContentSourceRepository';
export {
  enqueueContentSourceProcessing,
} from './jobs/contentSourceQueue';
export { startContentSourceProcessingWorker } from './jobs/contentSourceWorker';
export type { ContentProcessingQueuePort } from './ports';
