import {randomUUID} from 'node:crypto';
import {withOperation} from '../../finops/meter';
import {importWorkContext} from '../../user-import/workContext';
import {logger} from '../../logger';

// Best-effort prewarming only. The authorized read path resolves any misses after
// a restart or saturation. Never hold a Find lease, retry, or notification open.
const jobs = new Map<string,()=>Promise<void>>();
let running = false;
export function warmVenuePhotos(sourceId:string, load:()=>Promise<void>) {
  if (jobs.size>=16 || jobs.has(sourceId)) return;
  jobs.set(sourceId,load);
  if (running) return;
  running=true;
  importWorkContext.exit(()=>setImmediate(async()=>{
    for (const [key, task] of jobs) {
      try {
        await withOperation({id:randomUUID(),kind:'background',action:'place_photo'},task);
      } catch { logger.warn('place.photo.warmup_unavailable'); }
      finally { jobs.delete(key); }
    }
    running=false;
  }));
}
