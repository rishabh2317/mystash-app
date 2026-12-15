export function youtubeChannelId(value: unknown): string | undefined {
  return typeof value === 'string' && /^UC[A-Za-z0-9_-]{22}$/.test(value) ? value : undefined;
}

export function channelIdFromAuthorUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^https:\/\/(?:www\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})\/?$/.exec(value);
  return match?.[1];
}

export function instagramAccountId(value: unknown): string | undefined {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^[1-9][0-9]{0,29}$/.test(id) ? id : undefined;
}
