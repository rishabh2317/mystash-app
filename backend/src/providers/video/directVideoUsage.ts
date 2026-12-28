import type { Observation } from '../../finops/meter';

export function videoUsage(body: any, status: number): Observation {
  const usage = body?.usageMetadata;
  const units: Record<string, number> = {};
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  let sum = 0;
  let valid = Array.isArray(usage?.promptTokensDetails);
  for (const detail of valid ? usage.promptTokensDetails : []) {
    if (!['AUDIO', 'VIDEO', 'TEXT', 'IMAGE'].includes(detail?.modality) || !count(detail.tokenCount)) {
      valid = false;
      continue;
    }
    const key = 'direct_video_input_' + detail.modality.toLowerCase();
    units[key] = (units[key] ?? 0) + detail.tokenCount;
    sum += detail.tokenCount;
  }
  const thinking = usage?.thoughtsTokenCount ?? 0;
  if (count(usage?.candidatesTokenCount) && count(thinking)) units.output = usage.candidatesTokenCount + thinking;
  // This Find model uses the same pinned unit price across input modalities.
  // A cache hit can span modalities. Keep raw counts for diagnostics, bill
  // the uncached remainder and the cache once, never guess a video/text split.
  const cached = usage?.cachedContentTokenCount ?? 0;
  const cacheValid = count(cached) && cached <= sum;
  const counters: Record<string,number> = { remote_video_requests: 1 };
  if (count(usage?.cachedContentTokenCount)) counters.cached = cached;
  if (cacheValid && cached > 0) {
    for (const [key,value] of Object.entries(units)) {
      if (!key.startsWith('direct_video_input_')) continue;
      counters[key] = value;
      delete units[key];
    }
    units.input = sum - cached;
    units.cached = cached;
  }
  return {
    status, units, requestId: typeof body?.responseId === 'string' ? body.responseId : undefined, model: typeof body?.modelVersion === 'string' ? body.modelVersion : undefined,
    complete: status === 200 && valid && sum > 0 && sum === usage.promptTokenCount &&
      cacheValid && count(units.output),
    counters
  };
}
