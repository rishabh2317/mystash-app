import type {Express} from 'express';

export function registerApiHealth(app: Express, available: () => Promise<boolean>) {
  app.get('/health', async (_req, res) => {
    const ok = await available();
    res.set('Cache-Control', 'no-store').status(ok ? 200 : 503).json({ok});
  });
}
