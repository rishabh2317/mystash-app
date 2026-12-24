import { Platform } from 'react-native';
import { analyticsHeaders } from '@/src/analytics/client';
import { getOrCreateAnonymousId } from '@/src/services/anonymousId';
import { newEventId } from '@/src/services/newEventId';
import { supabase } from '@/src/services/supabase';

export class EngagementApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = 'EngagementApiError';
  }
}

export type CreatorAnalyticsSummary = {
  totals: {
    views: number;
    followers: number;
    saves: number;
    shares: number;
    productRedirects: number;
  };
  collections: {
    collectionId: string;
    title: string | null;
    views: number;
    saves: number;
    shares: number;
    productRedirects: number;
  }[];
};

export type ReelLikeSummary = {
  liked: boolean;
  likeCount: number;
};

function apiBase(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin && process.env.EXPO_PUBLIC_PUBLIC_STASH_ENABLED === 'true') return window.location.origin;
  const base = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL?.replace(/\/$/, '');
  if (!base) {
    throw new EngagementApiError('Mystash service is not configured.', 500);
  }
  return base;
}

async function bearerToken(owner?: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token || (owner && data.session?.user.id !== owner)) {
    throw new EngagementApiError('Not authenticated', 401);
  }
  return token;
}

async function optionalBearerToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await optionalBearerToken();
  const headers: Record<string, string> = {
    ...analyticsHeaders(),
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function engagementRequest(path: string, method: 'GET' | 'POST' | 'DELETE',
  owner?: string | null, eventId?: string, fields?: Record<string,string>) {
  const token = owner === null && method === 'GET' ? null : await bearerToken(owner ?? undefined);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${apiBase()}/engagement/${path}`, {
      method, signal: controller.signal, cache: 'no-store',
      headers: {
        ...(method === 'GET' ? {} : {...analyticsHeaders(), 'Content-Type': 'application/json'}),
        ...(token ? {Authorization: `Bearer ${token}`} : {}),
        Accept: 'application/json',
      },
      body: method === 'GET' ? undefined : JSON.stringify({event_id: eventId ?? newEventId(), ...fields}),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new EngagementApiError(body?.error ?? 'Engagement request failed', res.status);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

async function followRequest(creatorId: string, method: 'GET' | 'POST' | 'DELETE', owner?: string, eventId?: string) {
  const body = await engagementRequest(`creators/${encodeURIComponent(creatorId)}/follow`,method,owner,eventId);
  if (method === 'GET' ? typeof body?.following !== 'boolean' :
      body?.ok !== true || (method === 'POST' && body?.state !== 'ACTIVE')) {
    throw new EngagementApiError('Invalid follow response', 502);
  }
  return body;
}

export async function followCreator(creatorId: string, eventId?: string, owner?: string): Promise<void> {
  await followRequest(creatorId, 'POST', owner, eventId);
}

export async function unfollowCreator(creatorId: string, eventId?: string, owner?: string): Promise<void> {
  await followRequest(creatorId, 'DELETE', owner, eventId);
}

export async function isFollowingCreator(creatorId: string, owner?: string): Promise<boolean> {
  return (await followRequest(creatorId, 'GET', owner)).following;
}

export async function listFollowingIds(): Promise<string[]> {
  return (await followingPage()).ids;
}

export async function followingPage(owner?: string, cursor?: string, signal?: AbortSignal) {
  const token = await bearerToken(owner);
  const query = owner ? '?page=1' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '') : '';
  const res = await fetch(`${apiBase()}/engagement/me/following${query}`, {
    signal,
    cache: 'no-store',
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new EngagementApiError(body.error ?? `Following list failed (${res.status})`, res.status);
  }
  const body = (await res.json()) as { following: { creator_id: string }[]; nextCursor?: string | null };
  if (!Array.isArray(body.following)) throw new EngagementApiError('Invalid following response', 502);
  return {ids: body.following.map(e => e.creator_id.trim()).filter(Boolean), next: body.nextCursor || null};
}

export async function listFollowingIncludes(creatorId: string): Promise<boolean> {
  const ids = await listFollowingIds();
  return ids.includes(creatorId);
}

export async function setCollectionSaved(id: string, saved: boolean, owner: string, creatorId?: string) {
  const body = await engagementRequest(`collections/${encodeURIComponent(id)}/save`,
    saved ? 'POST' : 'DELETE', owner, undefined, saved && creatorId ? {creator_id: creatorId} : undefined);
  if (body?.ok !== true || (saved && body.state !== 'ACTIVE')) {
    throw new EngagementApiError('Invalid save response', 502);
  }
}

export async function savedPage(owner: string, cursor?: string, ids?: string[]) {
  const body = await engagementRequest('me/saves?page=1' + (ids ? '&ids=' + encodeURIComponent(ids.join(',')) : '') + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), 'GET', owner);
  if (!Array.isArray(body?.saves) || body.saves.some((e: {collection_id?:unknown} | null) => !e?.collection_id || typeof e.collection_id !== 'string') ||
      (body.nextCursor != null && typeof body.nextCursor !== 'string')) {
    throw new EngagementApiError('Invalid saves response', 502);
  }
  return {ids: body.saves.map((e: {collection_id:string}) => e.collection_id) as string[],
    next: (body.nextCursor || null) as string | null, truncated: body.filtered !== true && body.nextCursor === undefined && body.saves.length >= 100};
}

export async function reelLikeStatus(id: string, owner: string | null, liked?: boolean, surface?: string) {
  const body = await engagementRequest(`reels/${encodeURIComponent(id)}/like`,
    liked === undefined ? 'GET' : liked ? 'POST' : 'DELETE', owner, undefined, surface ? {surface} : undefined);
  if (typeof body?.liked !== 'boolean' || (liked !== undefined && liked !== body.liked) ||
      !Number.isSafeInteger(body.like_count) || body.like_count < 0) {
    throw new EngagementApiError('Invalid Like response', 502);
  }
  return {active: body.liked as boolean, count: body.like_count as number};
}

export async function recordCollectionView(input: {
  collectionId: string;
  creatorId?: string | null;
  surface?: string | null;
  eventId?: string;
}): Promise<void> {
  const token = await optionalBearerToken();
  const body: Record<string, string> = {
    event_id: input.eventId ?? newEventId(),
  };
  if (input.creatorId) body.creator_id = input.creatorId;
  if (input.surface) body.surface = input.surface;
  if (!token) body.anonymous_id = await getOrCreateAnonymousId();

  const res = await fetch(
    `${apiBase()}/engagement/collections/${encodeURIComponent(input.collectionId)}/view`,
    {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new EngagementApiError(errBody.error ?? `View failed (${res.status})`, res.status);
  }
}

export async function recordCollectionShare(input: {
  collectionId: string;
  creatorId?: string | null;
  surface?: string | null;
  eventId?: string;
}): Promise<void> {
  const token = await optionalBearerToken();
  const body: Record<string, string> = {
    event_id: input.eventId ?? newEventId(),
  };
  if (input.creatorId) body.creator_id = input.creatorId;
  if (input.surface) body.surface = input.surface;
  if (!token) body.anonymous_id = await getOrCreateAnonymousId();

  const res = await fetch(
    `${apiBase()}/engagement/collections/${encodeURIComponent(input.collectionId)}/share`,
    {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new EngagementApiError(errBody.error ?? `Share failed (${res.status})`, res.status);
  }
}

export async function recordCreatorShare(input: {
  creatorId: string;
  surface?: string | null;
  eventId?: string;
}): Promise<void> {
  const token = await optionalBearerToken();
  const body: Record<string, string> = {
    event_id: input.eventId ?? newEventId(),
  };
  if (input.surface) body.surface = input.surface;
  if (!token) body.anonymous_id = await getOrCreateAnonymousId();

  const res = await fetch(
    `${apiBase()}/engagement/creators/${encodeURIComponent(input.creatorId)}/share`,
    {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new EngagementApiError(
      errBody.error ?? `Creator share failed (${res.status})`,
      res.status,
    );
  }
}

/** Creator analytics from Engagement denorm mirrors (`GET /engagement/me/analytics`). */
export async function getMyCreatorAnalytics(signal?: AbortSignal): Promise<CreatorAnalyticsSummary> {
  const token = await bearerToken();
  const res = await fetch(`${apiBase()}/engagement/me/analytics`, {
    method: 'GET',
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new EngagementApiError(
      errBody.error ?? `Analytics failed (${res.status})`,
      res.status,
    );
  }
  const body = (await res.json()) as {
    totals?: {
      views?: number;
      followers?: number;
      saves?: number;
      shares?: number;
      product_redirects?: number;
    };
    collections?: {
      collection_id?: string;
      title?: string | null;
      views?: number;
      saves?: number;
      shares?: number;
      product_redirects?: number;
    }[];
  };
  return {
    totals: {
      views: Number(body.totals?.views) || 0,
      followers: Number(body.totals?.followers) || 0,
      saves: Number(body.totals?.saves) || 0,
      shares: Number(body.totals?.shares) || 0,
      productRedirects: Number(body.totals?.product_redirects) || 0,
    },
    collections: (body.collections ?? []).map((c) => ({
      collectionId: String(c.collection_id ?? ''),
      title: c.title ?? null,
      views: Number(c.views) || 0,
      saves: Number(c.saves) || 0,
      shares: Number(c.shares) || 0,
      productRedirects: Number(c.product_redirects) || 0,
    })),
  };
}
