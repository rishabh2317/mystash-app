import type { ChatCompletion } from 'openai/resources/chat/completions';
import { measured, type Observation, type Units } from './meter';

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function numeric(values: Record<string, unknown>): Units {
  return Object.fromEntries(Object.entries(values).filter((pair): pair is [string,number] => count(pair[1])));
}
function safeModel(value: unknown) {
  return typeof value === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(value) ? value : undefined;
}
export function openAiUsage(value: Pick<ChatCompletion,'model'|'usage'>): Observation {
  const u = value.usage;
  const input = u?.prompt_tokens, cached = u?.prompt_tokens_details?.cached_tokens, output = u?.completion_tokens;
  // Long-context rates differ. Leave these requests for an explicit tariff.
  const complete = count(input) && input <= 272000 && count(cached) && cached <= input && count(output);
  return {complete, model:safeModel(value.model),
    counters:numeric({input, output, cached, total:u?.total_tokens, reasoning:u?.completion_tokens_details?.reasoning_tokens}),
    units:numeric({input:count(input) && count(cached) && cached<=input ? input-cached : undefined, cached, output})};
}

type Api = 'serper'|'google_cse'|'places'|'tavily'|'gemini';
export function meteredFetch(transport: typeof fetch, provider: Api, stage: string, sku: string, model?: string, retry = 0): typeof fetch {
  return (url, init) => measured(provider,stage,() => transport(url,init),async response => {
    const base = {status:response.status, requestId:response.headers.get('x-request-id') ?? undefined};
    if (!response.ok) return {...base,complete:false,units:{}};
    if (provider !== 'tavily' && provider !== 'gemini') return {...base,complete:true,units:{[sku]:1}};
    // Numeric allowlist only. Parsing a clone preserves the original provider contract.
    const body = await response.clone().json().catch(() => null);
    if (provider === 'tavily') {
      const credits = body?.usage?.credits;
      return {...base, complete:count(credits),units:numeric({credit:credits})};
    }
    const u = body?.usageMetadata;
    const input = u?.promptTokenCount, cached = u?.cachedContentTokenCount ?? 0;
    const output = u?.candidatesTokenCount, thinking = u?.thoughtsTokenCount ?? 0;
    const candidates = Array.isArray(body?.candidates) ? body.candidates : [];
    const queries = candidates.flatMap((c: {groundingMetadata?: {webSearchQueries?: unknown[]}}) =>
      c.groundingMetadata?.webSearchQueries ?? []).length;
    // Missing grounding evidence is unknown, including on blocked/empty generations.
    const grounded = candidates.some((c: {groundingMetadata?: {webSearchQueries?: unknown[]}}) =>
      Array.isArray(c.groundingMetadata?.webSearchQueries));
    return {...base, model:safeModel(body?.modelVersion ?? model),
      complete:count(input) && count(cached) && cached<=input && count(output) && count(thinking) && !!grounded,
      counters:numeric({input,cached,output,thinking,total:u?.totalTokenCount}),
      units:numeric({input:count(input) && count(cached) && cached<=input ? input-cached : undefined,
        cached, output:count(output) && count(thinking) ? output+thinking : undefined, grounding:grounded ? queries : undefined})};
  },retry,model);
}
