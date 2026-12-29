import { readFindMemberships } from './find/membershipQuery';
import { syncImportPlaces } from '../place/syncImportPlaces';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createContentSourceService } from '../content-source/factory';
import { createUserImportBagSync } from '../content-source/processing/userImportBagSync';
import { SupabasePlaceRepository } from '../place/SupabasePlaceRepository';
import { SupabaseUserImportRepository } from './SupabaseUserImportRepository';
import { UserImportService } from './UserImportService';
import type { UserImportBagSyncPort, UserImportContentSourcePort } from './ports';

export function createUserImportContentSourcePort(
  admin: SupabaseClient,
): UserImportContentSourcePort {
  const contentSource = createContentSourceService(admin);
  return {
    getOrCreate: (normalizedUrl, version) => contentSource.getOrCreate(normalizedUrl, version),
    getById: (id) => contentSource.getById(id),
    listProducts: (id) => contentSource.listProducts(id),
    requestProcessing: (params) => contentSource.requestProcessing(params),
    requestReprocessing: (params) => contentSource.requestReprocessing(params),
  };
}

export function createUserImportService(
  admin: SupabaseClient,
  contentSource?: UserImportContentSourcePort,
  bagSync?: UserImportBagSyncPort | null,
): UserImportService {
  const places = new SupabasePlaceRepository(admin);
  return new UserImportService(
    new SupabaseUserImportRepository(admin),
    contentSource ?? createUserImportContentSourcePort(admin),
    bagSync === undefined ? createUserImportBagSync(admin) : bagSync,
    {
      reserveRetry:async id=>{
        if(process.env.MYSTASH_TOKEN_PILOT_ENABLED!=='true')return true;
        const job=await admin.from('token_jobs').select('mode,state').eq('id',id).maybeSingle();
        if(job.error)throw job.error;
        if(job.data?.mode!=='enforce')return true;
        const r=await admin.rpc('token_reserve',{p_op:id,p_retry:true});
        if(r.error)throw r.error;
        return r.data==='reserved';
      },
      tokenHeld:async id=>{
        if(process.env.MYSTASH_TOKEN_PILOT_ENABLED!=='true')return false;
        const {data,error}=await admin.from('token_jobs').select('state').eq('id',id).eq('mode','enforce').maybeSingle();
        if(error)throw error;
        return data?.state==='held';
      },
      memberships: (userId: string, ids: string[]) => readFindMemberships(admin, userId, ids),
      syncPlaces: (row) => syncImportPlaces(places, row),
    },
  );
}

export { InMemoryUserImportRepository } from './InMemoryUserImportRepository';
export { UserImportService, UserImportServiceError } from './UserImportService';
export type { UserImportBagSyncPort, UserImportContentSourcePort } from './ports';
