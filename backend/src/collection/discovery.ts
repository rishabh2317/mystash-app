import type { Express } from 'express';
import { requireAuthUser } from '../auth/requireAuth';
import { createSupabaseAdmin } from '../supabase';

const uuid = (x: unknown) => typeof x === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const ids = (x: unknown, max: number) => Array.isArray(x) && x.length <= max && x.every(uuid);

export function discoveryQuery(kind: string, body: Record<string, unknown>, viewer: string | null) {
  if (kind === 'summaries' && ids(body.ids, 20) && ids(body.shelves, 8)) {
    return {
      name: 'discovery_summaries',
      args: { p_viewer: viewer, p_ids: body.ids, p_shelves: body.shelves },
    };
  }
  const { cursor, limit, exclude, previews } = body;
  if (
    kind !== 'creators' ||
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 15 ||
    typeof previews !== 'boolean' ||
    (exclude != null && !uuid(exclude))
  )
    return null;
  const key = cursor as { at: string; id: string } | null;
  if (
    key != null &&
    (!uuid(key.id) ||
      typeof key.at !== 'string' ||
      key.at.length > 40 ||
      !Number.isFinite(Date.parse(key.at)))
  )
    return null;
  return {
    name: 'discovery_creators',
    args: {
      p_viewer: viewer,
      p_exclude: exclude ?? null,
      p_limit: limit,
      p_previews: previews,
      p_before: key?.at ?? null,
      p_after_id: key?.id ?? null,
    },
  };
}

export function registerDiscoveryRoutes(app: Express) {
  app.post('/discovery/:kind', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const viewer = req.headers.authorization
        ? await requireAuthUser(req, res, { requireVerifiedEmail: false })
        : null;
      if (req.headers.authorization && !viewer) return;
      const query = discoveryQuery(String(req.params.kind), req.body ?? {}, viewer?.id ?? null);
      if (!query) {
        res.status(400).json({ error: 'Invalid discovery request' });
        return;
      }
      const { data, error } = await createSupabaseAdmin().rpc(query.name, query.args);
      if (error || !data) throw new Error('Discovery read failed');
      res.json(data);
    } catch {
      res.status(503).json({ error: 'Discovery unavailable' });
    }
  });
}
