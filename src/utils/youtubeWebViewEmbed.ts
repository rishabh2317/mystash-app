import Constants from 'expo-constants';

const DEFAULT_YT_PARENT_ORIGIN = 'https://mystash.app';

/** 11-char id from any common YouTube / Shorts / embed URL shape (same as home feed). */
export function extractYoutubeVideoIdFromUrl(embedOrWatchUrl: string): string | null {
  const u = embedOrWatchUrl.trim();
  const m =
    u.match(/(?:embed\/|\/shorts\/|\/v\/|youtu\.be\/|v=)([a-zA-Z0-9_-]{11})/) ??
    u.match(/([a-zA-Z0-9_-]{11})(?=[?&]|$)/);
  return m?.[1] ?? null;
}

/**
 * Must be https and must NOT be youtube.com — same-origin there breaks embed (Error 152/153).
 * Reads `expo.extra.youtubeEmbedOrigin` from app.json (same as YouTubeReelItem).
 */
export function resolveYoutubeParentOrigin(): string {
  const extra = Constants.expoConfig?.extra as { youtubeEmbedOrigin?: string } | undefined;
  const raw = (extra?.youtubeEmbedOrigin ?? DEFAULT_YT_PARENT_ORIGIN).trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(raw)) return DEFAULT_YT_PARENT_ORIGIN;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (!host || host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      return DEFAULT_YT_PARENT_ORIGIN;
    }
    return `${u.protocol}//${u.host}`;
  } catch {
    return DEFAULT_YT_PARENT_ORIGIN;
  }
}

/** Update crop without changing the iframe src, which would reload the player. */
export function youtubeCropScript(scale: number): string {
  const next = Number.isFinite(scale) && scale > 0 ? scale : 1.16;
  return `(function(){var iframe=document.getElementById('videoPlayer');if(iframe){iframe.style.transform='scale(${next})';iframe.style.transformOrigin='center center';}true;})();`;
}

export type YoutubeWebHtmlOptions = {
  /**
   * Replay the video instead of letting it end. YouTube's end screen shows the
   * video title, channel, a replay button and the Shorts watermark, none of
   * which belong on an inline editorial player.
   */
  loop?: boolean;
  /** Noninteractive Collection preview. Watch retains its existing input handling. */
  preview?: boolean;
};

/** HTML document + iframe params used by the home feed WebView (must match `baseUrl`). */
export function buildYoutubeWebHtml(
  videoId: string,
  parentOrigin: string,
  cropScale = 1.12,
  options: YoutubeWebHtmlOptions = {},
): string {
  const scale = Number.isFinite(cropScale) && cropScale > 0 ? cropScale : 1.12;
  const q = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    playsinline: '1',
    controls: '0',
    modestbranding: '1',
    rel: '0',
    iv_load_policy: '3',
    fs: '0',
    enablejsapi: '1',
    origin: parentOrigin,
  });
  if (options.preview) q.set('disablekb', '1');
  if (options.loop) {
    // `loop` only takes effect on a single-video embed when the video is also
    // the playlist, per the IFrame Player API.
    q.set('loop', '1');
    q.set('playlist', videoId);
  }
  const src = 'https://www.youtube.com/embed/' + encodeURIComponent(videoId) + '?' + q.toString();

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
    .crop-container {
      position: relative; width: 100vw; height: 100vh; overflow: hidden;
      display: flex; justify-content: center; align-items: center;
    }
    iframe#videoPlayer {
      position: absolute; top: 0; left: 0; width: 100vw; height: 100vh; border: none;
      transform: scale(${scale}); transform-origin: center center;
      ${options.preview ? `width: 300vw; height: 300vh; top: -100vh; left: -100vw;
        transform: scale(${scale / 3}); pointer-events: none;` : ''}
    }
  </style>
</head>
<body>
  <div class="crop-container">
    <script>
      window.__mystashPendingMuted = true;
      window.__mystashPlayer = null;
      function ytCmd(func, args) {
        var iframe = document.getElementById('videoPlayer');
        if (!iframe || !iframe.contentWindow) return;
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), '*');
      }
      window.__mystashSetMuted = function(muted) {
        window.__mystashPendingMuted = muted;
        try {
          if (muted) ytCmd('mute');
          else {
            ytCmd('unMute');
            ytCmd('setVolume', [100]);
            ytCmd('playVideo');
          }
        } catch (e) {}
      };
      window.__mystashSetPlaying = function(playing) {
        try {
          if (playing) ytCmd('playVideo');
          else ytCmd('pauseVideo');
        } catch (e) {}
      };
      window.__mystashPostedFrame = false;
      window.addEventListener('message', function(event) {
        var origin = event.origin || '';
        if (origin && origin.indexOf('youtube.com') === -1 && origin !== 'null') return;
        var data = event.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data); } catch (e) { return; }
        }
        ${options.preview ? `if (data && data.event === 'infoDelivery' && data.info && data.info.playerState === 1) {
          data = {event:'onStateChange', info:1};
        }` : ''}
        if (!data || data.event !== 'onStateChange') return;
        var state = typeof data.info === 'number' ? data.info : Number(data.info);
        if (state === 1 && !window.__mystashPostedFrame && window.ReactNativeWebView) {
          window.__mystashPostedFrame = true;
          window.ReactNativeWebView.postMessage('firstFrame');
        }
      });
    </script>
    <iframe
      id="videoPlayer"
      src="${src}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowfullscreen
      onload="(function(){try{window.__mystashSetMuted(window.__mystashPendingMuted);var iframe=document.getElementById('videoPlayer');if(iframe&&iframe.contentWindow){iframe.contentWindow.postMessage(JSON.stringify({event:'listening',id:'videoPlayer',channel:'widget'}),'*');}ytCmd('playVideo');if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage('iframeLoaded')}catch(e){}})()"
    ></iframe>
  </div>
</body>
</html>`;
}
