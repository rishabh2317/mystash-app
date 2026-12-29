import { measured, addResource } from '../finops/meter';
import { assertImportWorkActive, importWorkContext } from '../user-import/workContext';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { freeTestFrameThreads } from '../workers/freeTestBudget';
import { adaptiveFrameCount, getPipelineConfig, uniformTimestampsMs } from '../config/pipelineConfig';
import type { FrameRef } from '../domain/types';
import { ingestLog } from '../pipeline/ingestLog';

export function runMediaTool(cmd: string, args: string[], timeoutMs = 60_000, stage?: 'whisper'): Promise<{ code: number; stdout: string; stderr: string }> {
  return measured('local',stage ?? (cmd === 'zbarimg' ? 'barcode_decode' : cmd === 'ffmpeg' ? 'ffmpeg' : 'ffprobe'), () => new Promise<{code:number; stdout:string; stderr:string}>((resolve) => {
    assertImportWorkActive();
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const signal = importWorkContext.getStore()?.signal;
    const stop = () => child.kill('SIGKILL');
    const timer = setTimeout(stop, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    const cleanup = () => { if (timer) clearTimeout(timer); signal?.removeEventListener('abort', stop); };
    child.once('close', cleanup);
    child.once('error', cleanup);

    child.stdout.on('data', (d) => {
      stdout = (stdout + String(d)).slice(-8192);
    });
    child.stderr.on('data', (d) => {
      stderr = (stderr + String(d)).slice(-8192);
    });
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.on('error', (err) => resolve({ code: 1, stdout, stderr: err.message }));
  }),value => ({units:{},counters:{exit_code:value.code},complete:true}));
}

export async function probeDurationMs(videoPath: string, fallback = 10_000): Promise<number> {
  const r = await runMediaTool('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    videoPath,
  ]);
  const sec = Number(r.stdout.trim());
  if (!Number.isFinite(sec) || sec <= 0) return fallback;
  return Math.floor(sec * 1000);
}

export async function extractFramesAtTimestamps(params: {
  videoPath: string;
  timestampsMs: number[];
  outDir: string;
  ingestId: string;
}): Promise<FrameRef[]> {
  await fs.mkdir(params.outDir, { recursive: true });
  const frames: FrameRef[] = [];

  for (let i = 0; i < params.timestampsMs.length; i++) {
    const ts = params.timestampsMs[i]!;
    const sec = (ts / 1000).toFixed(3);
    const file = path.join(params.outDir, `frame_${String(i).padStart(3, '0')}.jpg`);
    const r = await runMediaTool('ffmpeg', [
      '-y',
      ...freeTestFrameThreads(),
      '-ss',
      sec,
      '-i',
      params.videoPath,
      ...freeTestFrameThreads(),
      '-frames:v',
      '1',
      '-q:v',
      '3',
      file,
    ]);
    if (r.code !== 0) {
      ingestLog('warn', 'frame_extract.ffmpeg_failed', {
        ingestId: params.ingestId,
        index: i,
        message: r.stderr.slice(0, 200),
      });
      continue;
    }
    const buf = await fs.readFile(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!buf?.length) continue;
    addResource('frames_produced');
    addResource('frame_file_bytes',buf.length);
    frames.push({
      index: i,
      timestampMs: ts,
      storagePath: file,
      localPath: file,
      base64Jpeg: buf.toString('base64'),
    });
  }
  return frames;
}

/** Score low-resolution samples within temporal bins so the closing shot gets a slot too. */
export function representativeTimes(pixels: Buffer, intervalMs: number, count: number): number[] {
  const width = 64, area = width * 36;
  const samples = Math.floor(pixels.length / area);
  const bins = Math.min(samples, count);
  const chosen: number[] = [];
  for (let bin = 0; bin < bins; bin++) {
    let best = -1, bestFrame = 0;
    for (let frame = Math.floor(bin * samples / bins); frame < Math.floor((bin + 1) * samples / bins); frame++) {
      const offset = frame * area;
      let detail = 0, change = 0;
      for (let i = width; i < area; i++) {
        detail += Math.abs(pixels[offset+i]! - pixels[offset+i-width]!);
        if (i % width) detail += Math.abs(pixels[offset+i]! - pixels[offset+i-1]!);
        if (frame) change += Math.abs(pixels[offset+i]! - pixels[offset+i-area]!);
      }
      const score = detail + Math.min(change, detail);
      if (score > best) { best = score; bestFrame = frame; }
    }
    chosen.push(Math.round(bestFrame * intervalMs));
  }
  return chosen;
}

async function scanShots(video: string, directory: string, duration: number) {
  // Bound decoded duration, samples, disk use and wall time independently.
  if (duration > 120_000) return null;
  await fs.mkdir(directory, { recursive: true });
  const raw = path.join(directory, 'scan.gray');
  const hz = Math.min(4, 96_000 / duration);
  try {
    const result = await runMediaTool('ffmpeg', ['-v','error','-y','-i',video,'-t','120',
      '-vf', `fps=${hz},scale=64:36`, '-frames:v','96','-pix_fmt','gray','-f','rawvideo',raw], 5000);
    if (result.code) return null;
    return {pixels:await fs.readFile(raw), intervalMs:1000 / hz};
  } finally { await fs.rm(raw, { force: true }); }
}

// Spend at most two existing sample slots on independently timed product labels.
// Keep samples on the rest of the timeline and leave stage-three capacity unchanged.
export function targetProductFrames(times:number[], targets:number[], duration:number) {
  const result=[...times];
  const used=new Set<number>();
  for(const time of targets) {
    if(used.size>=Math.min(2,Math.floor(times.length/2))) break;
    if(!Number.isFinite(time)||time<0||time>=duration || [...used].some(i=>Math.abs(result[i]-time)<1000))continue;
    const index=result.reduce((best,t,i)=>Math.abs(t-time)<Math.abs(result[best]-time)?i:best,0);
    if(used.has(index)) continue;
    used.add(index);
    result[index]=time;
  }
  return result.sort((a,b)=>a-b);
}

export async function extractAdaptiveFrames(params: {
  videoPath: string;
  outDir: string;
  ingestId: string;
  maxFrames?: number;
  scanShots?: boolean;
  targetTimes?: number[];
}): Promise<{ frames: FrameRef[]; durationMs: number; suggestedTimes?: number[]; requestedFrames?: number; durationUnknown?: boolean }> {
  const measuredDuration = await probeDurationMs(params.videoPath, 0);
  const durationMs = measuredDuration || 10_000;
  const durationSec = durationMs / 1000;
  let count = adaptiveFrameCount(durationSec);
  if (params.maxFrames != null) count = Math.min(count, params.maxFrames);
  const cfg = getPipelineConfig();
  count = Math.min(count, cfg.stage3MaxFrames);
  const scan = params.scanShots ? await scanShots(params.videoPath, params.outDir, durationMs) : null;
  const shots = scan ? representativeTimes(scan.pixels, scan.intervalMs, count) : [];
  const planned = shots.length === count ? shots : uniformTimestampsMs(durationMs, count);
  const timestamps = params.targetTimes ? targetProductFrames(planned, params.targetTimes, durationMs) : planned;
  const frames = await extractFramesAtTimestamps({
    videoPath: params.videoPath,
    timestampsMs: timestamps,
    outDir: params.outDir,
    ingestId: params.ingestId,
  });
  return { frames, durationMs, requestedFrames: timestamps.length, durationUnknown: !measuredDuration, suggestedTimes: scan ? representativeTimes(scan.pixels, scan.intervalMs, cfg.stage3MaxFrames) : [] };
}

/** Merge existing Stage-2 frames with additional Stage-3 timestamps up to max. */
export function planStage3Timestamps(
  durationMs: number,
  existing: FrameRef[],
  maxTotal: number,
  suggestedTimes: number[] = [],
  targetTimes: number[] = [],
): number[] {
  const remaining = Math.max(0, maxTotal - existing.length);
  const selected = existing.map(frame => frame.timestampMs);
  const suggested = new Set(suggestedTimes.filter(t => Number.isFinite(t) && t >= 0 && t < durationMs));
  const candidates = [...new Set([...suggested,...uniformTimestampsMs(durationMs,maxTotal)])];
  const added: number[] = [];
  // Give missed label cues at most half of the remaining capacity. Leave
  // the rest to the existing shot-change and temporal-gap policy.
  for (const t of targetTimes) {
    if (added.length >= Math.min(2,Math.floor(remaining/2))) break;
    if (!Number.isFinite(t) || t < 0 || t >= durationMs || selected.some(s=>Math.abs(s-t)<750)) continue;
    added.push(t); selected.push(t);
  }
  while (candidates.length && added.length < remaining) {
    const distance = (time: number) => selected.reduce((min, t) => Math.min(min, Math.abs(t - time)), Infinity);
    const priority = (t: number) => distance(t) < 250 ? -1 : Number(suggested.has(t));
    candidates.sort((a,b) => priority(b) - priority(a) || distance(b) - distance(a));
    const next = candidates.shift()!;
    if (distance(next) < 250) break;
    added.push(next);
    selected.push(next);
  }
  return added.sort((a, b) => a - b);
}
