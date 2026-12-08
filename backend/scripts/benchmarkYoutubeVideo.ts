// Operator-only benchmark arm. Never imported by the API or workers.
import { createHash } from 'node:crypto';
import { measured, withOperation, type Observation } from '../src/finops/meter';
import { createSupabaseAdmin } from '../src/supabase';
import { uuid } from '../src/user-import/share/contracts';

export function videoUsage(body: any, status: number): Observation {
  const usage = body?.usageMetadata;
  const units: Record<string, number> = {};
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  let sum = 0;
  let valid = Array.isArray(usage?.promptTokensDetails);
  for (const detail of valid ? usage.promptTokensDetails : []) {
    if (!['AUDIO','VIDEO','TEXT','IMAGE'].includes(detail?.modality) || !count(detail.tokenCount)) {
      valid = false;
      continue;
    }
    const key = 'direct_video_input_' + detail.modality.toLowerCase();
    units[key] = (units[key] ?? 0) + detail.tokenCount;
    sum += detail.tokenCount;
  }
  const thinking = usage?.thoughtsTokenCount ?? 0;
  if (count(usage?.candidatesTokenCount) && count(thinking)) units.output = usage.candidatesTokenCount + thinking;
  return {status, units, model: typeof body?.modelVersion === 'string' ? body.modelVersion : undefined,
    complete: status === 200 && valid && sum > 0 && sum === usage.promptTokenCount &&
      !(usage.cachedContentTokenCount ?? 0) && count(units.output),
    counters: {remote_video_requests:1, ...(count(usage?.cachedContentTokenCount) ? {cached:usage.cachedContentTokenCount} : {})}};
}

async function benchmark(run: string, video: string) {
  if (process.env.FIND_GEMINI_VIDEO_BENCHMARK !== 'true' || process.env.FINOPS_METERING_ENABLED !== 'true')
    throw new Error('The benchmark and metering flags must both be enabled.');
  if (!uuid.test(run) || !/^[A-Za-z0-9_-]{11}$/.test(video)) throw new Error('Expected run UUID and public YouTube video ID.');
  const model = process.env.FIND_GEMINI_VIDEO_MODEL;
  const key = process.env.GEMINI_API_KEY;
  if (!key || !model || !/^gemini-[a-z0-9.-]+$/.test(model)) throw new Error('Configure an approved benchmark model and key.');
  const digest = createHash('sha256').update([run.toLowerCase(),video,'direct_video'].join('/')).digest('hex');
  const id = [digest.slice(0,8),digest.slice(8,12),'8'+digest.slice(13,16),'a'+digest.slice(17,20),digest.slice(20,32)].join('-');
  const db = createSupabaseAdmin();
  await withOperation({id, kind:'background', action:'youtube_direct_video_benchmark',sourceType:'youtube'}, async () => {
    // One admission per case/run. A crash after dispatch requires manual reconciliation.
    const admission = await db.from('finops_benchmark_members').insert({run_id:run, operation_id:id, arm:'gemini_direct_video'});
    if (admission.error) throw new Error('Benchmark case already admitted or database unavailable.');
    const body = await measured('gemini','direct_youtube_clip',async () => {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
        headers:{'content-type':'application/json','x-goog-api-key':key},
        body:JSON.stringify({contents:[{parts:[{fileData:{fileUri:'https://www.youtube.com/watch?v='+video},
          videoMetadata:{startOffset:'0s',endOffset:'60s',fps:1}},
          {text:'List only clearly visible products and places with timestamps in seconds and visible identifying evidence. Omit guesses. Return an empty list when unsupported.'}]}],
          generationConfig:{maxOutputTokens:512,responseMimeType:'application/json'}})
      });
      return {status:response.status, data:await response.json()};
    }, result=>videoUsage(result.data,result.status),0,model);
    if(body.status!==200) throw new Error('Video benchmark request failed. Inspect recorded usage.');
    const closed=await db.from('finops_benchmark_members').update({closed_at:new Date().toISOString()})
      .eq('operation_id',id).eq('run_id',run).eq('arm','gemini_direct_video');
    if(closed.error) throw new Error('Could not close the benchmark receipt.');
    console.log(JSON.stringify({operationId:id,video,review:body.data.candidates?.[0]?.content?.parts?.map((p:{text?:string})=>p.text)}));
  });
}
if (require.main===module) benchmark(process.argv[2]??'',process.argv[3]??'').catch(error=>{
  console.error(error.message); process.exitCode=1;
});
