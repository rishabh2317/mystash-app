import type {SupabaseClient} from '@supabase/supabase-js';
import type {ContentSourceResolutionService} from '../processing/ContentSourceResolutionService';
import {logger} from '../../logger';

/** PostgreSQL leases bound retries across workers and survive process restarts. */
export function startOfferRecovery(db:SupabaseClient, service:ContentSourceResolutionService) {
  let stopped=false;
  let timer:NodeJS.Timeout;
  const poll=async()=>{
    let delay=15000;
    try {
      const {data,error}=await db.rpc('find_claim_offer_retry').abortSignal(AbortSignal.timeout(5000));
      if(error) throw error;
      if(data && !stopped) {
        await service.retryOffers(data.sourceId,data.productId,data.country,data.lease);
        delay=1000;
      }
    } catch {
      logger.warn({event:'find.offers.recovery_failed'},'Find offer recovery deferred');
    } finally {
      if(!stopped) timer=setTimeout(poll,delay);
    }
  };
  timer=setTimeout(poll,1000);
  return ()=>{stopped=true;clearTimeout(timer);};
}
