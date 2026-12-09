import type {SupabaseClient} from '@supabase/supabase-js';

export async function assertTokenRuntime(db:SupabaseClient,env:NodeJS.ProcessEnv=process.env) {
  if(env.NODE_ENV!=='production' && env.RENDER!=='true' && env.MYSTASH_TOKEN_PILOT_ENABLED!=='true')return;
  if(env.FINOPS_METERING_ENABLED!=='true'||env.MYSTASH_TOKEN_PILOT_ENABLED!=='true')
    throw Error('Paid runtime requires FinOps and wallet admission');
  const {data,error}=await db.rpc('token_release_contract').abortSignal(AbortSignal.timeout(5000));
  if(error||data!==2)throw Error('Token release schema incompatible');
}
