// Explicit opt-in smoke test on public, untagged product URLs. No paid providers.
const { previewProductLink } = require('../src/pipeline/productLinkPreview.ts');
// Deliberately cold, no writes or API keys.
const admin = {
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    upsert: async () => ({ error: null }),
  }),
};
const { creatorFailure, creatorQuality, canCompleteManually } = require('../src/pipeline/creatorRecovery.ts');
const samples =
  process.argv.length > 2
    ? require('node:fs').readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean)
    : [
        'https://www.amazon.in/dp/B0FQG8MSVT',
        'https://www.amazon.in/dp/B0DGHYQCTQ',
        'https://www.flipkart.com/honeylush-jinhao-159-black-fountain-pen-silver-clip-ink-converter-medium-nib/p/itm39e56feb274ba',
        'https://luxe.ajio.com/jacques-lemans-men-wrist-watch-p-806b/p/703314564_brown',
        'https://casiostore.bhawar.com/collections/watches/products/casio-ltp-vt01d-1budf-womens-watch',
        'https://luxury.tatacliq.com/junghans-41488400-form-watch-for-men/p-mp000000013173468',
      ];
async function check(url) {
  const start = Date.now(),
    host = new URL(url).hostname;
  try {
    const { image, name, price, brand, pageEvidence, pageRead } = await previewProductLink(admin, url, {
      creatorLink: true,
      traceId: 'smoke',
      ingestId: 'smoke',
      allowAiFallback: false,
    });
    const card = { name, price, brand, sku: pageEvidence?.sku, pageRead };
    const row = {
      host,
      ...card,
      soldOut: pageEvidence?.soldOut,
      image: !!image,
      ms: Date.now() - start,
      quality: creatorQuality({ name, price, image }),
    };
    console.log(JSON.stringify(row));
    return row;
  } catch (error) {
    const row = {
      host,
      reason: creatorFailure(error.message),
      ms: Date.now() - start,
      quality: 0,
      manual: await canCompleteManually(url, error.message),
    };
    console.log(JSON.stringify(row));
    return row;
  }
}
async function benchmark() {
  const rows = [];
  for (let i = 0; i < samples.length; i += 6)
    rows.push(...(await Promise.all(samples.slice(i, i + 6).map(check))));
  const durations = rows.map((row) => row.ms).sort((a, b) => a - b);
  const summary = {
    links: rows.length,
    identified: rows.filter((r) => r.quality > 0).length,
    complete: rows.filter((r) => r.quality === 100).length,
    manual: rows.filter((r) => r.manual).length,
    p95: durations[Math.ceil(durations.length * 0.95) - 1],
  };
  console.log(JSON.stringify(summary));
  if (summary.identified < Number(process.env.STUDIO_MIN_IDENTIFIED ?? 0)) process.exitCode = 1;
}
benchmark().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
