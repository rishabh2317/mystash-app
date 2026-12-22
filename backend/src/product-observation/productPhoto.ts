// Pure display policy shared by Expo and API projections. Never rewrite a purchase URL.
// Only touch plain resize operations, never signatures, access tokens or asset selectors.
function unsignedResize(raw: string): URL | null {
  if (!raw.includes('?') || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null;
    for (const [key, value] of url.searchParams.entries()) {
      if (key === 'io' && /^(width|height):[1-9]\d{0,4}$/.test(value)) continue;
      if (!/^(quality|q|w|h|width|height)$/.test(key) || !/^\d{1,5}$/.test(value)) return null;
    }
    return url;
  } catch { return null; }
}

export function productPhotoUrl(raw: string): string {
  const url = unsignedResize(raw);
  // Transform asset endpoints reject the long-form "io=width:..." syntax.
  if (!url?.searchParams.has('io') || !/^\/transform\/[a-f0-9-]{36}\//i.test(url.pathname)) return raw;
  url.searchParams.delete('io');
  return url.href;
}

// Only used after a failed decode. Keep the exact asset path and quality.
export function originalPhotoUrl(raw: string): string | null {
  const url = unsignedResize(raw);
  if (!url) return null;
  const keys = ['io','width','height','w','h'];
  if (!keys.some(key => url.searchParams.has(key))) return null;
  for (const key of keys) url.searchParams.delete(key);
  return url.href;
}
