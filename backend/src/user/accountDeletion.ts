import { createHash, randomUUID } from 'node:crypto';
import type { Express } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createConnectedAccountService } from '../connected-accounts/factory';
import { logger } from '../logger';
import { createNotificationService } from '../notifications/factory';
import { getSharedSearchService } from '../search/factory';
import { pageCreatorCollections } from '../search/schedule';
import { createSupabaseAdmin, createSupabaseUserClient } from '../supabase';

const receiptFormat = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const pollIntervalMs = 30_000;
const deadlineMs = 30 * 24 * 60 * 60_000;

function receiptHash(receipt: unknown) {
  return typeof receipt === 'string' && receiptFormat.test(receipt)
    ? createHash('sha256').update(receipt.toLowerCase()).digest('hex')
    : null;
}

export function registerAccountDeletionRoutes(app: Express): void {
  app.post('/users/me/delete', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const hash = receiptHash(req.body?.receipt);
    if (!hash) { res.status(400).json({ error: 'A deletion receipt is required.' }); return; }
    if (!req.headers.authorization) { res.sendStatus(401); return; }
    try {
      const auth = await createSupabaseUserClient(req.headers.authorization).auth.getUser();
      if (auth.error || !auth.data.user) { res.sendStatus(401); return; }
      const result = await createSupabaseAdmin().rpc('request_account_deletion', {
        p_user: auth.data.user.id, p_receipt_hash: hash,
      });
      if (result.error) throw result.error;
      res.sendStatus(result.data === true ? 202 : 409);
    } catch {
      logger.error('account_deletion.request_failed');
      res.status(503).json({ error: 'Account deletion is temporarily unavailable.' });
    }
  });

  // The receipt is a random bearer secret. Keep it out of URLs and logs.
  app.post('/account-deletion/status', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const hash = receiptHash(req.body?.receipt);
    if (!hash) { res.sendStatus(404); return; }
    try {
      const { data, error } = await createSupabaseAdmin().from('account_deletion_requests')
        .select('completed_at').eq('receipt_hash', hash).maybeSingle();
      if (error) throw error;
      if (!data) { res.sendStatus(404); return; }
      res.json({ status: data.completed_at ? 'completed' : 'pending' });
    } catch {
      res.sendStatus(503);
    }
  });
}

async function removeSearchDocuments(db: SupabaseClient, user: string) {
  const search = getSharedSearchService();
  await search.deleteEntity('creator', user);
  await pageCreatorCollections(async (after) => {
    let query = db.from('collections').select('id').eq('creator_id', user).order('id').limit(100);
    if (after) query = query.gt('id', after);
    const { data, error } = await query;
    if (error) throw error;
    return data.map(({ id }) => String(id));
  }, async (ids) => {
    for (const id of ids) await search.deleteEntity('collection', id);
  });
}

export async function processAccountDeletion(db: SupabaseClient): Promise<boolean> {
  const lease = randomUUID();
  const claim = await db.rpc('claim_account_deletion', { p_lease: lease });
  if (claim.error) throw claim.error;
  const job = claim.data?.[0] as { user_id: string; requested_at: string } | undefined;
  if (!job) return false;
  const args = { p_user: job.user_id, p_lease: lease };

  try {
    if (Date.now() - Date.parse(job.requested_at) >= deadlineMs) {
      logger.error('account_deletion.deadline_exceeded');
    }
    await removeSearchDocuments(db, job.user_id);
    const connected = createConnectedAccountService(db);
    for (const account of await connected.listForUser(job.user_id)) {
      if (account.status !== 'disconnected') await connected.disconnect(job.user_id, account.id);
    }
    if (!(await createNotificationService(db).purgeUser(job.user_id)).done) {
      throw new Error('Notification purge remains incomplete');
    }

    for (;;) {
      const files = await db.rpc('account_deletion_files', args);
      if (files.error) throw files.error;
      const rows = files.data as { bucket: string; path: string }[];
      if (!rows.length) break;
      const bucket = rows[0].bucket;
      const removed = await db.storage.from(bucket).remove(
        rows.filter((file) => file.bucket === bucket).map((file) => file.path),
      );
      if (removed.error || !removed.data?.length) throw new Error('Storage purge remains incomplete');
    }

    const completion = await db.rpc('complete_account_deletion', args);
    if (completion.error) throw completion.error;
    if (completion.data !== true) throw new Error('Account deletion lease expired');
  } catch (cause) {
    const retry = await db.rpc('retry_account_deletion', args);
    if (retry.error) throw retry.error;
    throw cause;
  }
  return true;
}

export function startAccountDeletionWorker() {
  let running = false;
  const poll = async () => {
    if (running) return;
    running = true;
    try {
      const db = createSupabaseAdmin();
      for (let processed = 0; processed < 10; processed++) {
        if (!await processAccountDeletion(db)) break;
      }
    } catch (error) {
      const code = (error as { code?: string }).code;
      logger.error({ code }, 'account_deletion.processing_failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void poll(), pollIntervalMs);
  timer.unref();
  void poll();
  return {
    name: 'account-deletion',
    waitUntilReady: async () => {},
    close: async () => { clearInterval(timer); },
  };
}
