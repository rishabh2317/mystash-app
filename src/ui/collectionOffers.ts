import type { ProductPageOffer } from '@/src/types/productPage';

type Load = (id: string) => Promise<ProductPageOffer[]>;

/** Publish each preview independently, keeping slow merchants off the critical path. */
export async function loadCollectionPreviews(
  ids: string[],
  load: Load,
  publish: (id: string, offers: ProductPageOffer[]) => void,
  cancelled: () => boolean,
) {
  const queue = new Set(ids).values();
  async function worker() {
    while (!cancelled()) {
      const next = queue.next();
      if (next.done) return;
      const offers = await load(next.value).catch(() => null);
      if (offers && !cancelled()) publish(next.value, offers);
    }
  }
  await Promise.all(Array.from({ length: Math.min(ids.length, 3) }, worker));
}
