/** Upstream media retrieval failed. Local storage, lease, and accounting failures are distinct. */
export class YoutubeDownloadFailed extends Error {}

/** The durable Find receipt admits no further video evidence for this attempt. */
export class YoutubeEvidenceExhausted extends Error {}

export type DownloadedVideo = {
  localPath: string;
  durationMs: number;
  title?: string;
};

export interface VideoProvider {
  readonly name: string;
  download(sourceUrl: string, workDir: string, options?: {singleAttempt:boolean}): Promise<DownloadedVideo>;
  cleanup?(localPath: string): Promise<void>;
}
