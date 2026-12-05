import { merchantDomains as domains } from './merchantDomains';

const byDomain = new Map<string, string>();
const byName = new Map<string, string>();
for (const [brand, hosts] of Object.entries(domains)) {
  byName.set(brand, brand);
  for (const host of hosts) byDomain.set(host, brand);
}

export type MerchantProvider = { key: string; domain: string; artwork?: string };

export function merchantProviders(values: readonly (string | null | undefined)[]): MerchantProvider[] {
  const providers = new Map<string, MerchantProvider>();
  for (const value of values) {
    const raw = value?.trim().toLowerCase();
    if (!raw) continue;
    let domain: string;
    const named = byName.get(raw.replace(/\s+/g, ''));
    if (named) {
      domain = domains[named][0];
    } else {
      try {
        const url = new URL(raw.includes('://') ? raw : 'https://' + raw);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
        domain = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
        if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(domain)) continue;
        if ((domain === 'google.com' || domain === 'google.co.in') && /^\/maps(?:\/|$)/.test(url.pathname)) domain = 'maps.google.com';
      } catch { continue; }
    }
    let host = domain;
    while (host.includes('.') && !byDomain.has(host)) host = host.slice(host.indexOf('.') + 1);
    const artwork = byDomain.get(host);
    const key = artwork ?? domain;
    if (!providers.has(key)) providers.set(key, { key, domain, artwork });
  }
  return [...providers.values()];
}
