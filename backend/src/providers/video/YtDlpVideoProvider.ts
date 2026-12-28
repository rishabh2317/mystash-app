import { currentOperation, localEvent } from '../../finops/meter';
import { randomUUID } from 'node:crypto';
import { guardedYoutubeDownload, YoutubeRateLimited, retryAfterMs, fallbackCooldownMs } from './youtubeCooldown';
import { assertImportWorkActive, importWorkContext } from '../../user-import/workContext';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { probeDurationMs } from '../../media/FrameExtractor';
import { YoutubeDownloadFailed, type DownloadedVideo, type VideoProvider } from './VideoProvider';

function run(cmd: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    assertImportWorkActive();
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const signal = importWorkContext.getStore()?.signal;
    const stop = () => child.kill('SIGKILL');
    const timer = setTimeout(stop, 60_000);
    signal?.addEventListener('abort', stop, { once: true });
    const cleanup = () => { if (timer) clearTimeout(timer); signal?.removeEventListener('abort', stop); };
    child.once('close', cleanup);
    child.once('error', cleanup);

    child.stderr.on('data', (d) => {
      stderr = (stderr + String(d)).slice(-16384);
    });
    child.on('close', (code) => resolve({ code: code ?? 1, stderr }));
    child.on('error', (err) => resolve({ code: 1, stderr: err.message }));
  });
}

export type YtDlpJsonProbe =
  | { ok: true; json: Record<string, unknown> }
  | { ok: false; stderr: string; code: number };

/** Metadata-only probe (no media download). Used by Instagram source adapter. */
export function probeYtDlpJson(
  sourceUrl: string,
  timeoutMs = 25_000,
): Promise<YtDlpJsonProbe> {
  return new Promise((resolve) => {
    assertImportWorkActive();
    const child = spawn(
      'yt-dlp',
      ['--js-runtimes', 'node', '-j', '--skip-download', '--no-playlist', '--no-warnings', sourceUrl],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    const signal = importWorkContext.getStore()?.signal;
    const stop = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', stop, { once: true });
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop); };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ ok: false, stderr: 'yt-dlp probe timed out', code: 1 });
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr = (stderr + String(d)).slice(-16384);
    });
    child.on('close', (code) => {
      cleanup();
      if (code !== 0) {
        resolve({ ok: false, stderr: stderr.slice(0, 800), code: code ?? 1 });
        return;
      }
      try {
        resolve({ ok: true, json: JSON.parse(stdout) as Record<string, unknown> });
      } catch {
        resolve({ ok: false, stderr: 'yt-dlp returned invalid JSON', code: 1 });
      }
    });
    child.on('error', (err) => {
      cleanup();
      resolve({ ok: false, stderr: err.message, code: 1 });
    });
  });
}

export class YtDlpVideoProvider implements VideoProvider {
  readonly name = 'yt-dlp';

  async download(sourceUrl: string, workDir: string, options?: {singleAttempt:boolean}): Promise<DownloadedVideo> {
    const host = new URL(sourceUrl).hostname.toLowerCase();
    const youtube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
    return youtube ? guardedYoutubeDownload(randomUUID(), () => this.fetchVideo(sourceUrl,workDir,true,options?.singleAttempt))
      : this.fetchVideo(sourceUrl,workDir,false);
  }

  private async fetchVideo(sourceUrl:string, workDir:string, youtube:boolean, singleAttempt=false):Promise<DownloadedVideo> {
    await fs.mkdir(workDir, { recursive: true });
    const outTemplate = path.join(workDir, 'video.%(ext)s');
    const python = youtube && process.env.MYSTASH_YOUTUBE_PYTHON;
    const r = await run(python || 'yt-dlp', [
      ...(python ? [path.resolve(__dirname,'../../../config/youtube-download.py')] : []),
      '--js-runtimes',
      'node',
      '-f',
      'bv*[height<=720]+ba/b[height<=720]/b',
      ...(singleAttempt ? ['--retries','0','--fragment-retries','0','--extractor-retries','0'] : []),
      '--merge-output-format',
      'mp4',
      '-o',
      outTemplate,
      '--no-playlist',
      sourceUrl,
    ]);
    if (r.code !== 0) {
      if (youtube && (r.code === 75 || /HTTP(?: Error| error| status(?: code)?)?[: ]+429\b/i.test(r.stderr))) {
        const hint = r.stderr.match(/^MYSTASH_YOUTUBE_429 ([^\r\n]*)/m)?.[1] ?? r.stderr.match(/^Retry-After:\s*([^\r\n]+)/im)?.[1];
        throw new YoutubeRateLimited(Date.now() + Math.max(1000,retryAfterMs(hint) ?? fallbackCooldownMs));
      }
      if (singleAttempt && /private video|members.only|confirm your age|age.restricted|copyright|not available in your country|video (?:has been removed|is unavailable)/i.test(r.stderr)) {
        throw new Error('Private video or restricted YouTube source');
      }
      const status = r.stderr.match(/HTTP Error (\d{3})/)?.[1];
      const message = youtube && status ? 'yt-dlp failed: HTTP '+status : `yt-dlp failed: ${r.stderr.slice(-300)}`;
      throw youtube ? new YoutubeDownloadFailed(message) : new Error(message);
    }

    const files = await fs.readdir(workDir);
    const vid = files.find((f) => f.startsWith('video.'));
    if (!vid) {
      const message = 'yt-dlp produced no video file';
      throw youtube ? new YoutubeDownloadFailed(message) : new Error(message);
    }
    const localPath = path.join(workDir, vid);
    const durationMs = await probeDurationMs(localPath);
    if (currentOperation()) await localEvent('video_file',{file_bytes:(await fs.stat(localPath)).size, duration_ms:durationMs});
    return { localPath, durationMs };
  }

  async cleanup(localPath: string): Promise<void> {
    try {
      await fs.rm(path.dirname(localPath), { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
