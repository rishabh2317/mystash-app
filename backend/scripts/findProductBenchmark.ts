// Public fixtures only. No configured account, cache, storage, AI, or writes.
import { parseIcecat, parseFood, type ProductKey } from '../src/product-intelligence/enrichment/productFacts';
import { productRequest, readProductResponse } from '../src/product-intelligence/enrichment/publicProducts';

async function benchmark() {
  const cases: [string, ProductKey][] = [
    ['icecat_gtin', { brand: 'DELL', gtin: '5397184119709' }],
    ['icecat_part', { brand: 'DELL', mpn: '5587-9709' }],
    ['food_gtin', { brand: 'Nutella', gtin: '3017620422003' }],
  ];
  for (const [label, key] of cases) {
    const food = label === 'food_gtin';
    const started = Date.now();
    try {
      const bytes = await readProductResponse(
        productRequest(food ? 'openfoodfacts' : 'icecat', key, 'openicecat-live'),
        {},
        850000,
        AbortSignal.timeout(8000),
      );
      const raw = bytes && JSON.parse(bytes.toString());
      const match = food ? parseFood(raw, key) : parseIcecat(raw, key, true);
      console.log({
        label,
        ms: Date.now() - started,
        bytes: bytes?.length,
        id: match?.id,
        specs: Object.keys(match?.specs ?? {}).length,
        photo: !!match?.image,
      });
      if (!match) process.exitCode = 1;
    } catch {
      console.log({ label, ms: Date.now() - started, error: 'source unavailable' });
      process.exitCode = 1;
    }
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
}
void benchmark();
