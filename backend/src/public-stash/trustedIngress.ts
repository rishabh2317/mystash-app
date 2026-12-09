import type { Express } from 'express';

export function configureTrustedIngress(app: Express, cidrs = process.env.MYSTASH_TRUSTED_INGRESS_CIDRS) {
  const ingress = cidrs?.split(',').map(value => value.trim()).filter(Boolean);
  if (ingress?.length) app.set('trust proxy', ingress);
}
