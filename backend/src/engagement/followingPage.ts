import type { RelationshipEdge } from './domain/types';
import { uuid } from '../user-import/share/contracts';

export type FollowingCursor = Pick<RelationshipEdge, 'updatedAt' | 'id'>;
export const followingPageSize = 40;

export function readFollowingCursor(value: unknown): FollowingCursor | undefined {
  if (typeof value !== 'string' || value.length > 200) return;
  const [updatedAt,id,extra] = Buffer.from(value,'base64url').toString().split('|');
  if (extra !== undefined || !uuid.test(id) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(updatedAt) ||
      !Number.isFinite(Date.parse(updatedAt))) return;
  return {updatedAt,id};
}

export function edgePage(edges: RelationshipEdge[], limit: number) {
  const page = edges.slice(0, limit);
  const last = page.at(-1);
  return {
    page,
    nextCursor: last && edges.length > page.length
      ? Buffer.from(last.updatedAt+'|'+last.id).toString('base64url') : null,
  };
}

export function followingPage(edges: RelationshipEdge[]) {
  const {page, nextCursor} = edgePage(edges, followingPageSize);
  return {following: page.map(e => ({ creator_id: e.objectId, updated_at: e.updatedAt })), nextCursor};
}
