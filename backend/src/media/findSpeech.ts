import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { CaptionCue } from '../domain/types';
import { addResource, measured } from '../finops/meter';
import { assertImportWorkActive } from '../user-import/workContext';
import { runMediaTool } from './FrameExtractor';
import type { VideoCoverage } from '../stages/findVideoPolicy';

type Speech = { state: VideoCoverage['speech']; cues: CaptionCue[]; language?: string };
export function usableCaptions(cues: CaptionCue[], duration: number) {
  if (!duration || !cues.length) return false;
  let end = 0,
    chars = 0;
  const gap = Math.min(30000, Math.max(4000, duration * 0.12));
  for (const cue of cues) {
    if (!/[\p{L}\p{N}]/u.test(cue.text) || /^\s*[\[(].*[\])]\s*$/.test(cue.text)) continue;
    if (cue.startMs > end + gap) return false;
    end = Math.max(end, Math.min(cue.startMs + 10000, cue.endMs ?? cue.startMs + 1500));
    chars += cue.text.length;
  }
  return chars >= Math.min(40, duration / 500) && end >= duration - gap;
}

export function parseSpeech(data: unknown, duration: number): Speech {
  const json = data as {
    result?: { language?: string };
    transcription?: { text: string; offsets: { from: number; to: number } }[];
  };
  const cues: CaptionCue[] = [];
  if (!Array.isArray(json?.transcription)) return { state: 'unavailable', cues };
  for (const row of json.transcription) {
    const startMs = row?.offsets?.from,
      endMs = row?.offsets?.to;
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs <= startMs ||
      startMs >= duration ||
      typeof row.text !== 'string'
    )
      continue;
    const text = row.text.trim();
    if (!text || /^\s*[\[(].*[\])]\s*$/.test(text) || text === cues.at(-1)?.text) continue;
    cues.push({ startMs, endMs: Math.min(duration, endMs), text });
  }
  const language = json.result?.language;
  return {
    state: cues.length ? 'transcribed' : 'unavailable',
    cues,
    language: typeof language === 'string' && /^[a-z]{2,3}$/.test(language) ? language : undefined,
  };
}

// The existing download owns this directory. Never upload audio or store raw
// transcripts in the shared cache. Bound decode, subprocess lifetime and output.
export async function transcribeFindVideo(video: string, duration: number): Promise<Speech> {
  const model = process.env.FIND_WHISPER_MODEL;
  const executable = process.env.FIND_WHISPER_BIN || 'whisper-cli';
  const unavailable: Speech = { state: 'unavailable', cues: [] };
  const limit = 1800000;
  if (!(duration > 0 && Number.isFinite(duration))) return unavailable;
  const dir = await fs.mkdtemp(path.join(path.dirname(video), 'speech-'));
  const file = path.join(dir, 'mono.wav'),
    output = path.join(dir, 'segments');
  try {
    const probe = await runMediaTool(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', video],
      5000,
    );
    if (probe.code) return unavailable;
    if (!probe.stdout.trim()) return { state: 'silent', cues: [] };
    if (!model) return unavailable;
    const audio = await runMediaTool(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-i',
        video,
        '-map',
        '0:a:0',
        '-t',
        String(limit / 1000),
        '-ac',
        '1',
        '-ar',
        '16000',
        '-c:a',
        'pcm_s16le',
        file,
      ],
      30000,
    );
    if (audio.code) return unavailable;
    const audioMs = Math.round((await fs.stat(file)).size / 32);
    addResource('find_audio_ms', audioMs);
    if (audioMs < 100) return unavailable;
    const result = await runMediaTool(
      executable,
      ['-m', model, '-l', 'auto', '-t', '2', '-np', '-oj', '-of', output, '-f', file],
      90000,
      'whisper',
    );
    assertImportWorkActive();
    if (result.code || (await fs.stat(output + '.json')).size > 4_000_000) return unavailable;
    const speech = parseSpeech(
      JSON.parse(await fs.readFile(output + '.json', 'utf8')),
      Math.min(duration, limit),
    );
    if (duration > limit && speech.cues.length) speech.state = 'partial';
    return speech;
  } catch (error) {
    assertImportWorkActive();
    if (error instanceof Error && /FinOps|token_work_held/.test(error.message)) throw error;
    return unavailable;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export async function recoverSpeech(
  video: string,
  duration: number,
  cues: CaptionCue[],
  transcribe = transcribeFindVideo,
): Promise<Speech> {
  if (usableCaptions(cues, duration)) return { state: 'captions', cues };
  return measured(
    'local',
    'find_speech',
    () => transcribe(video, duration),
    (speech) => ({
      complete: true,
      units: {},
      counters: {
        duration_ms: Math.round(duration),
        speech_cues: speech.cues.length,
        unavailable: Number(speech.state === 'unavailable'),
        silent: Number(speech.state === 'silent'),
      },
    }),
  );
}
