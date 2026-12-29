// Trust explicit publisher domains. The search ranker's brand-substring signal is insufficient here.
export const manufacturers: Record<string, string> = {
  oneplus: 'oneplus.com',
  nothing: 'nothing.tech',
  bose: 'bose.com',
  jbl: 'jbl.com',
  sony: 'sony.com',
  apple: 'apple.com',
  samsung: 'samsung.com',
  lenovo: 'lenovo.com',
  fitbit: 'fitbit.com',
  google: 'google.com',
  nike: 'nike.com',
  adidas: 'adidas.com',
  zara: 'zara.com',
};
const words = (value?: string | null) =>
  (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// A family is only a lookup hint for a visibly identified model. Independent
// merchant facts must still support both the manufacturer and exact model.
export function manufacturerHint(model?: string | null) {
  const family = words(model);
  if (/^(?:airpods|iphone|ipad|macbook|imac|airtag|homepod)\s/.test(family)) return 'Apple';
  if (/^galaxy (?:buds|watch|tab|[saz]\d)/.test(family)) return 'Samsung';
  if (/^pixel (?:buds|watch|\d)/.test(family)) return 'Google';
  return null;
}

// Use only explicit regional storefronts for a known manufacturer.
const storefronts: Record<string, string> = {
  ...manufacturers,
  sennheiser: 'sennheiser-hearing.com',
  jlab: 'jlab.com',
};
export function regionalStore(raw: string) {
  try {
    const host = new URL(raw).hostname;
    const match = /^([a-z]{2})\.sennheiser-hearing\.com$/.exec(host);
    return match?.[1]?.toUpperCase();
  } catch {
    return undefined;
  }
}

export function manufacturerStore(url: URL, brand?: string | null) {
  const domain = storefronts[words(brand)];
  return (
    !!domain &&
    url.protocol === 'https:' &&
    ([domain, 'www.' + domain, 'store.' + domain, 'shop.' + domain].includes(url.hostname) ||
      (domain === 'sennheiser-hearing.com' && /^[a-z]{2}\.sennheiser-hearing\.com$/.test(url.hostname))) &&
    /\/(?:shop|buy|products?)(?:\/|$)/i.test(url.pathname)
  );
}
