import {buildFindVideoRequest, modelEndpoint} from '../../../backend/src/providers/video/geminiRequest.ts';

// Only the server-owned Find worker can schedule this bounded video analysis.
Deno.serve(async (req:Request) => {
  const match = /^Bearer ([^ ]{20,4096})$/.exec(req.headers.get('authorization') ?? '');
  if (!match) return new Response(null, {status: 403});
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[1]));
  const fingerprint = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  if (fingerprint !== Deno.env.get('FIND_VIDEO_WORKER_DIGEST')) return new Response(null, {status: 403});
  if (req.method!=='POST') return new Response(null,{status:405});
  if (Deno.env.get('SB_REGION')!=='ap-south-1') return new Response(null,{status:503});
  const apiKey=Deno.env.get('FIND_VIDEO_GEMINI_KEY');
  if (!apiKey) return new Response(null,{status:503});
  const raw=await req.text();
  if (raw.length>8192) return new Response(null,{status:413});
  let input;
  try { input=JSON.parse(raw); } catch { return new Response(null,{status:400}); }
  const check=input?.checkAccess===true;
  if (!check && (typeof input?.video!=='string' || !/^[A-Za-z0-9_-]{11}$/.test(input.video) ||
    typeof input.scope?.products!=='boolean' || typeof input.scope.places!=='boolean' ||
    !(input.scope.products||input.scope.places) || typeof input.sourceContext!=='string' || input.sourceContext.length>1200)) return new Response(null,{status:400});
  const res=await fetch(check?modelEndpoint:modelEndpoint+':generateContent',{
    method:check?'GET':'POST',redirect:'error',signal:AbortSignal.any([req.signal,AbortSignal.timeout(30000)]),
    headers:{'x-goog-api-key':apiKey,'content-type':'application/json'},
    body:check?undefined:JSON.stringify(buildFindVideoRequest(input.video,input.scope,input.sourceContext)),
  });
  return new Response(res.body,{status:res.status,headers:{'content-type':'application/json','cache-control':'no-store'}});
});
