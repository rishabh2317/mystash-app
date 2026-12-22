/** Only the canonical Instagram embed may host the Collection preview. */
export function instagramPreviewUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || !['instagram.com', 'www.instagram.com'].includes(url.hostname)) return null;
    const id = url.pathname.match(/^\/(?:reel|reels|tv|p)\/([\w-]+)(?:\/|$)/)?.[1];
    return id ? 'https://www.instagram.com/p/' + id + '/embed/?captioned=0' : null;
  } catch {
    return null;
  }
}

/** Keep the provider's own video node and stream. Reveal only a playing frame,
 * never the surrounding widget, sign-in prompt, or a failed embed. */
export const INSTAGRAM_PREVIEW_SCRIPT = `
(function () {
  if (location.hostname !== 'www.instagram.com' || !/\\/embed\\/?$/.test(location.pathname)) return;
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport) viewport.content = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no';
  const style = document.createElement('style');
  style.textContent =
    'html,body { min-width:0!important; width:100%!important; background:black!important; margin:0!important; overflow:hidden!important; }' +
    'body * { visibility:hidden!important; pointer-events:none!important; }' +
    'body [data-preview-parent] { transform:none!important; contain:none!important; overflow:visible!important; clip-path:none!important; }' +
    'body video[data-preview] { visibility:visible!important; position:fixed!important; inset:0!important; width:100vw!important; height:100vh!important; max-width:none!important; max-height:none!important; transform:none!important; margin:0!important; padding:0!important; min-width:0!important; min-height:0!important; object-fit:contain!important; object-position:center!important; }' +
    'video::-webkit-media-controls { display:none!important; }';
  document.head.appendChild(style);
  let active;
  function prepare() {
    const video = document.querySelector('video');
    if (!video || active === video) return;
    active = video;
    for (let parent = video.parentElement; parent; parent = parent.parentElement) {
      parent.setAttribute('data-preview-parent','');
    }
    video.setAttribute('data-preview','');
    const fit = () => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      video.style.setProperty('width', viewport.width + 'px', 'important');
      video.style.setProperty('height', viewport.height + 'px', 'important');
    };
    fit();
    window.visualViewport?.addEventListener('resize', fit);
    video.controls = false;
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    const ready = () => {
      if (video === active && !video.paused && video.readyState >= 2) {
        window.ReactNativeWebView.postMessage('firstFrame');
      }
    };
    video.addEventListener('playing', ready, {once:true});
    let retries = 0;
    video.addEventListener('pause', () => {
      if (video === active && !document.hidden && video.isConnected && retries++ < 2) {
        video.play().catch(() => {});
      }
    });
    video.play().then(ready).catch(() => {});
  }
  const observer = new MutationObserver(prepare);
  observer.observe(document.body, {childList:true, subtree:true});
  prepare();
  setTimeout(() => observer.disconnect(), 12000);
})();
true;`;
