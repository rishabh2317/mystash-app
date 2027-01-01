import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import type { CaptionCue, MultimodalContext } from '../domain/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { currentOperation, meteringEnabled, addResource } from '../finops/meter';

export type VideoVersion = 'v1' | 'v2';
export const videoVersion = new AsyncLocalStorage<VideoVersion>();
// Consistent for all users of the same public source and across queue retries.
// A client cannot select a costlier policy through a request header.
export function assignedVersion(source: string): VideoVersion {
  if (process.env.FIND_VIDEO_VERSION === 'v2') return 'v2';
  if (process.env.FIND_VIDEO_VERSION !== 'both') return 'v1';
  const bucket = createHash('sha256').update(source).digest().readUInt32BE(0) % 100;
  const percent = Number(process.env.FIND_V2_PERCENT ?? 50);
  return bucket < Math.min(100, percent) ? 'v2' : 'v1';
}

// Both initial processing and late merchant retries must use the same source policy.
export function sourceVideoVersion(source: {id: string; findVersion?: VideoVersion}): VideoVersion {
  return process.env.FIND_VIDEO_VERSION === 'both' && source.findVersion
    ? source.findVersion : assignedVersion(source.id);
}

export const videoCacheVersion = 'video-v2-refined-7';
export const videoLimit = 32;
export type VideoCoverage = {
  version: 'v2';
  satisfied?: { products: boolean; places: boolean };
  route?: 'metadata' | 'speech' | 'gemini' | 'frames' | 'partial';
  expected?: number;
  expectedProducts?: number;
  expectedPlaces?: number;
  caption?: string;
  textIdentity?: boolean;
  clipSeconds?: number;
  speech: 'unknown' | 'captions' | 'transcribed' | 'silent' | 'unavailable' | 'partial';
  visual: 'missing' | 'clip' | 'sampled' | 'partial';
  durationMs: number;
  frames: number;
  requested: { products: boolean; places: boolean };
  windows: number;
  processed: number;
  declined: number;
  truncated: boolean;
};
export function complete(c: VideoCoverage) {
  if (c.declined || c.windows !== c.processed || c.route === 'partial') return false;
  if (c.satisfied)
    return (
      (!c.requested.products || (c.satisfied.products && !c.truncated)) &&
      (!c.requested.places || c.satisfied.places)
    );
  return (
    ['captions', 'silent', 'transcribed'].includes(c.speech) &&
    c.visual === 'sampled' &&
    !c.truncated &&
    c.processed === c.windows &&
    !c.declined
  );
}

// Split on Unicode code points, prefer whitespace. No stride or head/middle/tail loss.
// Timed tracks use a one-cue overlap so names crossing boundaries survive.
export function* transcriptWindows(
  text: string,
  cues: CaptionCue[] = [],
): Generator<{ text: string; cues: CaptionCue[] }> {
  const timed =
    cues.length > 0 &&
    cues
      .map((c) => c.text)
      .join(' ')
      .trim() === text.trim();
  if (!timed) {
    let start = 0;
    do {
      let end = Math.min(text.length, start + 12000);
      if (end < text.length) {
        const space = text.lastIndexOf(' ', end);
        if (space > start + 11000) end = space;
        if (/[\uDC00-\uDFFF]/.test(text[end]!)) end--;
      }
      yield { text: text.slice(start, end), cues: [] as CaptionCue[] };
      if (end === text.length) break;
      start = end - 160;
      if (/[\uDC00-\uDFFF]/.test(text[start]!)) start--;
    } while (start < text.length);
    return;
  }
  let block: CaptionCue[] = [],
    length = 0;
  for (const cue of cues) {
    if (block.length && (length + cue.text.length > 12000 || block.length >= 150)) {
      yield { text: block.map((c) => c.text).join(' '), cues: block };
      block =
        block.length > 1 &&
        block.at(-1)!.text.length < 500 &&
        block.at(-1)!.text.length + cue.text.length + 1 <= 12000
          ? [block.at(-1)!]
          : [];
      length = (block[0]?.text.length ?? 0) + 1;
    }
    if (cue.text.length > 12000) {
      for (const part of transcriptWindows(cue.text))
        yield { text: part.text, cues: [{ ...cue, text: part.text }] };
      continue;
    }
    block.push(cue);
    length += cue.text.length + 1;
  }
  if (block.length) yield { text: block.map((c) => c.text).join(' '), cues: block };
}

// A visual pass receives only the surrounding speech. Long speech has already
// been processed in full in the text pass, so do not pay to resend it.
export function frameContext(ctx: MultimodalContext): MultimodalContext {
  if (ctx.transcript.length <= 12000 && (ctx.transcript.cues?.length ?? 0) <= 150) return ctx;
  const cues = (ctx.transcript.cues ?? [])
    .filter((c) =>
      ctx.frames.some(
        (f) => f.timestampMs >= c.startMs - 1500 && f.timestampMs <= (c.endMs ?? c.startMs) + 1500,
      ),
    )
    .slice(0, 150);
  const text = cues
    .map((c) => c.text)
    .join(' ')
    .slice(0, 12000);
  return { ...ctx, transcript: { ...ctx.transcript, text, cues, length: text.length, available: !!text } };
}

// Include longer product clips only when the same ledger covers the extra
// samples. Keep the original 60s request if only the base allowance fits.
export function budgetedClipSeconds(requested: number, remaining: number, base: number) {
  const length = Math.min(180, Math.max(60, Math.ceil(requested)));
  return remaining >= Math.ceil((base * length) / 60) ? length : 60;
}

// One budget for all extra reasoning in this attempt. Existing provider meters
// still record actual input/output, retries and USD under the original operation.
export function videoBudget(admin: SupabaseClient, coverage: VideoCoverage, replay = false) {
  let remaining = 10;
  return async (stage: 'text' | 'visual' | 'deep' | 'clip', clip?: { seconds: number }) => {
    // A very long transcript must leave a dispatch for the visual timeline.
    let allowed = remaining > (stage === 'text' ? 1 : 0);
    if (allowed && !replay) {
      const op = currentOperation();
      allowed = !!op && meteringEnabled();
      if (allowed && op) {
        try {
          const { data, error } = await admin
            .rpc('find_video_remaining_micros', { p_op: op.id })
            .abortSignal(AbortSignal.timeout(3000));
          const estimate = Number(
            process.env['FIND_V2_' + stage.toUpperCase() + '_MICROS'] ??
              { text: 1000, visual: 7500, deep: 3000, clip: 5500 }[stage],
          );
          allowed = !error && data != null && estimate > 0 && Number(data) >= estimate;
          if (allowed && stage === 'clip' && clip)
            clip.seconds = budgetedClipSeconds(clip.seconds, Number(data), estimate);
        } catch {
          // An unreachable ledger must not authorize spend or discard existing leads.
          allowed = false;
        }
      }
    }
    if (!allowed) {
      coverage.declined++;
      addResource('video_budget_declined');
      return false;
    }
    remaining--;
    addResource('video_' + stage + '_passes');
    return true;
  };
}
