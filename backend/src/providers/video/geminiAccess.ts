export const findVideoModel = 'gemini-3.5-flash-lite';
export const modelEndpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + findVideoModel;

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
  if (!key) { geminiModelAccess = 'missing_key'; return; }
  try {
    const response = await fetch(modelEndpoint,{headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(15000),redirect:'error'});
    const body = await response.json().catch(()=>null);
    geminiModelAccess = response.ok && body?.supportedGenerationMethods?.includes('generateContent')
      ? 'available' : `HTTP ${response.status} ${geminiErrorReason(body)}`;
  } catch { geminiModelAccess = 'unreachable'; }
}
