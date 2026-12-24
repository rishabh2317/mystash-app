import { parseSupportedVideoUrl } from './sourceIdentity';

// This contract is also imported by the Expo client. Keep it platform independent.
export function studioVideo(value?: string | null) {
  if (!value || !/^https?:\/\//i.test(value.trim()) || /[\s\\]/.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
    if (host === 'instagram.com') {
      const reel = url.pathname.match(/^\/reels?\/([\w-]+)\/?$/);
      return reel ? parseSupportedVideoUrl('https://www.instagram.com/reel/' + reel[1] + '/') : null;
    }
    const id = host === 'youtu.be' ? url.pathname.match(/^\/([\w-]+)\/?$/)?.[1]
      : host !== 'youtube.com' ? null
      : url.pathname === '/watch' ? url.searchParams.get('v')
      : url.pathname.match(/^\/shorts\/([\w-]+)\/?$/)?.[1];
    return id && /^[\w-]{11}$/.test(id) ? parseSupportedVideoUrl('https://www.youtube.com/watch?v=' + id) : null;
  } catch {
    return null;
  }
}
