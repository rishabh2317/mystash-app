import {modelEndpoint} from './geminiRequest';

export function regionalVideoRequest(payload:unknown) {
  if (process.env.FIND_GEMINI_REGIONAL_WORKER !== 'true') return;
  const endpoint=new URL(process.env.SUPABASE_URL ?? '');
  if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.supabase.co')) throw new Error('Invalid regional worker endpoint');
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error('Missing regional worker credential');
  const options:RequestInit={method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{authorization:'Bearer '+serviceKey,'content-type':'application/json','x-region':'ap-south-1'},
    body:JSON.stringify(payload)};
  return {url:new URL('/functions/v1/find-youtube-visual',endpoint),options};
}

export function geminiErrorReason(body:unknown):string {
  const error = (body as {error?:{status?:string;message?:string;details?:{reason?:string}[]}} | null)?.error;
  const code = (s:unknown) => typeof s === 'string' && /^[A-Z_]{2,80}$/.test(s) ? s : '';
  const reason = Array.isArray(error?.details) ? error.details.find(d => code(d?.reason))?.reason : '';
  const message = error?.message ?? '';
  if (/user location is not supported/i.test(message)) return 'UNSUPPORTED_LOCATION';
  if (/API key expired/i.test(message)) return 'API_KEY_EXPIRED';
  if (/key was reported as leaked/i.test(message)) return 'API_KEY_REPORTED_LEAKED';
  return [code(error?.status),code(reason)].filter(Boolean).join(' ') || 'UNKNOWN';
}

// One non-generative model metadata request at worker startup. The readiness route reads the result.
export let geminiModelAccess = 'unchecked';
export async function checkGeminiModelAccess() {
  if (process.env.FIND_GEMINI_YOUTUBE_FALLBACK !== 'true' || process.env.FINOPS_METERING_ENABLED !== 'true') return;
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key && process.env.FIND_GEMINI_REGIONAL_WORKER !== 'true') { geminiModelAccess = 'missing_key'; return; }
  try {
    const regional=regionalVideoRequest({checkAccess:true});
    const response = regional ? await fetch(regional.url,regional.options) : await fetch(modelEndpoint,{headers:{'x-goog-api-key':key ?? ''},signal:AbortSignal.timeout(15000),redirect:'error'});
    const body = await response.json().catch(()=>null);
    geminiModelAccess = response.ok && body?.supportedGenerationMethods?.includes('generateContent')
      ? 'available' : `HTTP ${response.status} ${geminiErrorReason(body)}`;
  } catch { geminiModelAccess = 'unreachable'; }
}
