import type { Express, Request, Response } from 'express';
import { requireAuthUser } from '../auth/requireAuth';
import { createSupabaseAdmin } from '../supabase';
import { createUserService, UserServiceError } from './factory';
import { logger } from '../logger';

async function requireUser(req: Request, res: Response) {
  return requireAuthUser(req, res, { requireVerifiedEmail: true });
}

function handleServiceError(res: Response, e: unknown): void {
  if (e instanceof UserServiceError) {
    res.status(e.statusCode).json({ error: e.message });
    return;
  }
  const msg = e instanceof Error ? e.message : 'Server error';
  if (/Invalid (account_status|creator_status) transition/i.test(msg)) {
    res.status(400).json({ error: msg });
    return;
  }
  logger.error(e);
  res.status(500).json({ error: msg });
}

export function registerUserRoutes(app: Express): void {
  app.post('/users/me/ensure', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      const row = await svc.ensureFromAuth(user);
      res.json({ user: await svc.getSettings(row.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.get('/users/me', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const settings = await svc.getSettings(user.id);
      if (!settings) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      res.json({ user: settings });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.get('/users/by-username/:username', async (req, res) => {
    try {
      const db = createSupabaseAdmin();
      const svc = createUserService(db);
      res.set('Cache-Control', 'private, no-store');
      const username = String(req.params.username ?? '');
      const profile = await svc.getPublicProfile(username);
      if (profile) {
        if (req.headers.authorization) {
          const viewer = await requireAuthUser(req, res, { requireVerifiedEmail: false });
          if (!viewer) return;
          const { data, error } = await db.from('profile_blocks').select('blocker')
            .or(`and(blocker.eq.${viewer.id},target.eq.${profile.id}),and(blocker.eq.${profile.id},target.eq.${viewer.id})`);
          if (error) throw error;
          if (data.some(row => row.blocker === viewer.id)) {
            res.status(403).json({ code: 'PROFILE_BLOCKED', target: profile.id });
            return;
          }
          if (data.length) {
            res.status(404).json({ error: 'User not found' });
            return;
          }
        }
        res.json({ user: profile });
        return;
      }
      const redirectTo = await svc.resolveUsernameRedirect(username);
      if (redirectTo) {
        res.status(301).json({ redirect_to_username: redirectTo });
        return;
      }
      res.status(404).json({ error: 'User not found' });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.patch('/users/me/profile', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const body = req.body as {
        display_name?: string | null;
        profile_photo_url?: string | null;
        bio?: string | null;
        website_url?: string | null;
        social_links?: Record<string, string>;
      };
      const updated = await svc.updateProfile(user.id, {
        displayName: body.display_name,
        profilePhotoUrl: body.profile_photo_url,
        bio: body.bio,
        websiteUrl: body.website_url,
        socialLinks: body.social_links,
      });
      res.json({ user: await svc.getSettings(updated.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.post('/users/me/username', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const username = String((req.body as { username?: string }).username ?? '');
      const updated = await svc.changeUsername(user.id, username);
      res.json({ user: await svc.getSettings(updated.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.patch('/users/me/locale', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const body = req.body as {
        shoppingLocale?: string | null;
        country?: string | null;
        language?: string | null;
        timezone?: string | null;
        countryDetectedAt?: string | null;
        lastLocationCheckAt?: string | null;
        countrySource?: 'location' | 'manual' | null;
      };
      const updated = await svc.updateLocale(user.id, {
        shoppingLocale:body.shoppingLocale,
        country: body.country,
        language: body.language,
        timezone: body.timezone,
        countryDetectedAt: body.countryDetectedAt,
        lastLocationCheckAt: body.lastLocationCheckAt,
        countrySource: body.countrySource,
      });
      res.json({ user: await svc.getSettings(updated.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.patch('/users/me/commerce-country', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const body = req.body as {
        country?: string;
        source?: 'location' | 'manual';
        countryDetectedAt?: string | null;
        lastLocationCheckAt?: string | null;
        force?: boolean;
      };
      if (!body.country || (body.source !== 'location' && body.source !== 'manual')) {
        res.status(400).json({ error: 'country and source (location|manual) are required' });
        return;
      }
      const result = await svc.updateCommerceCountry(user.id, {
        country: body.country,
        source: body.source,
        countryDetectedAt: body.countryDetectedAt,
        lastLocationCheckAt: body.lastLocationCheckAt,
        force: body.force === true,
      });
      res.json({
        user: await svc.getSettings(result.user.id),
        changed: result.changed,
      });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.post('/users/me/creator/start', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const updated = await svc.startCreatorOnboarding(user.id);
      res.json({ user: await svc.getSettings(updated.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.post('/users/me/creator/complete', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const updated = await svc.completeCreatorOnboarding(user.id);
      res.json({ user: await svc.getSettings(updated.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.post('/users/me/creator/abandon', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      const updated = await svc.abandonCreatorOnboarding(user.id);
      res.json({ user: await svc.getSettings(updated.id) });
    } catch (e) {
      handleServiceError(res, e);
    }
  });

  app.post('/users/me/delete', async (req, res) => {
    try {
      const user = await requireUser(req, res);
      if (!user) return;
      const svc = createUserService(createSupabaseAdmin());
      await svc.ensureFromAuth(user);
      await svc.deleteAccount(user.id);
      res.json({ ok: true });
    } catch (e) {
      handleServiceError(res, e);
    }
  });
}
