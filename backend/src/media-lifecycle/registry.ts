import type {SupabaseClient} from '@supabase/supabase-js';
import {createHash} from 'node:crypto';
/** Registers immutable bytes and their durable evidence dependency. No signed URLs are persisted. */
export async function registerMedia(db:SupabaseClient,input:{sourceId:string;role:'master'|'preview'|'frame';bucket:'ingest-frames'|'find-private-images';path:string;bytes:Buffer}):Promise<string>{
 const {data,error}=await db.rpc('product_media_register',{p_source:input.sourceId,p_role:input.role,p_bucket:input.bucket,p_path:input.path,
 p_digest:createHash('sha256').update(input.bytes).digest('hex'),p_size:input.bytes.length}).abortSignal(AbortSignal.timeout(15000));
 if(error||typeof data!=='string')throw new Error('media_registration_unavailable');return data;
}
