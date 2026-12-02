import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { extractFramesAtTimestamps } from '../../media/FrameExtractor';
import { getBullmqCommandRedis } from '../../workers/redisConnection';
import { logger } from '../../logger';
import { YoutubeRateLimited } from './youtubeCooldown';
import { YtDlpVideoProvider } from './YtDlpVideoProvider';

export const youtubeProbeJob = 'youtube-frame-probe';

export async function probeYoutubeFrame(initial = false) {
  const redis = getBullmqCommandRedis();
  if (initial && await redis.exists('find:youtube:probe:last')) return;
  // A previous worker may claim the first scheduled job during a rolling deploy.
  // Check once on the new worker as well, coalescing concurrent startup/scheduled checks.
  if (!(await redis.set('find:youtube:probe:recent','1','PX',120_000,'NX'))) return;
  const started = Date.now();
  const videoId = process.env.FIND_YOUTUBE_PROBE_VIDEO_ID || 'T0A8OxmcY_U';
  if (!/^[\w-]{11}$/.test(videoId)) throw new Error('Invalid YouTube probe video ID');
  const directory = await mkdtemp(path.join(tmpdir(),'find-youtube-probe-'));
  let status: string;
  let retryAt: number | undefined;
  let phase = 'download';
  try {
    const video = await new YtDlpVideoProvider().download('https://www.youtube.com/shorts/'+videoId,directory);
    phase = 'frame';
    const frames = await extractFramesAtTimestamps({videoPath:video.localPath, timestampsMs:[0],outDir:directory, ingestId:youtubeProbeJob});
    if (!frames[0]?.base64Jpeg) throw new Error('No frame decoded');
    status = 'healthy';
  } catch (error) {
    if (error instanceof YoutubeRateLimited) {
      status = error.deferred ? 'cooldown' : 'rate_limited';
      retryAt = error.retryAt;
    } else status = 'failed';
  } finally {
    await rm(directory,{recursive:true,force:true});
  }
  const previous = await getBullmqCommandRedis().getset('find:youtube:probe:last', JSON.stringify({
    status, phase, checkedAt:new Date().toISOString(), videoId, retryAt,
  }));
  const fields = {videoId,status,phase,retryAt,previous:previous ? JSON.parse(previous).status : null,durationMs:Date.now()-started};
  if (status === 'healthy') logger.info(fields,'find.youtube.probe');
  else logger.warn(fields,'find.youtube.probe');
  return fields;
}
