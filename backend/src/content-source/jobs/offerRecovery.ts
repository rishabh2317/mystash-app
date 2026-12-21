import {schedulePoll} from '../../workers/pollWakeups';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {ContentSourceResolutionService} from '../processing/ContentSourceResolutionService';
import {logger} from '../../logger';

/** PostgreSQL leases bound retries across workers and survive process restarts. */
export function startOfferRecovery(db:SupabaseClient, service:Pick<ContentSourceResolutionService,'retryOffers'>) {
  let stopped=false;
  let cancel:()=>void;
  const poll=async()=>{
    let delay=15000;
    let idle=false;
    try {
      const {data,error}=await db.rpc('find_claim_offer_retry').abortSignal(AbortSignal.timeout(5000));
      if(error) throw error;
      idle=!data;
      if(data && !stopped) {
        await service.retryOffers(data.sourceId,data.productId,data.country,data.lease);
        delay=1000;
      }
    } catch {
      logger.warn({event:'find.offers.recovery_failed'},'Find offer recovery deferred');
    } finally {
      if(!stopped) cancel=schedulePoll('offer',poll,delay,idle);
    }
  };
  cancel=schedulePoll('offer',poll,1000,false);
  return ()=>{stopped=true;cancel();};
}
