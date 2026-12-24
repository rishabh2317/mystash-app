/** Canonical in-app Collection path for share/deep-link. */
export function collectionPath(collectionId: string): string {
  return `/collection/${collectionId.trim()}`;
}

/** Canonical in-app Creator path for share/deep-link. */
export function creatorPath(username: string): string {
  const handle = username.trim().replace(/^@/, '');
  return `/creator/${encodeURIComponent(handle)}`;
}

export function collectionShareUrl(id: string, origin = process.env.EXPO_PUBLIC_COLLECTION_SHARE_ORIGIN || 'https://mystash.in') {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id.trim())) {
    throw new Error('Invalid collection link.');
  }
  // Staging uses a build-time HTTPS origin. Never inherit an inbound host or query parameter.
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin) || new URL(origin).origin !== origin) {
    throw new Error('Invalid collection sharing origin.');
  }
  return origin + collectionPath(id);
}
