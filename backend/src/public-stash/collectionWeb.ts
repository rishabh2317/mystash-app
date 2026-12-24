import type { Express, Request } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createCollectionService } from '../collection/factory';
import { createUserService } from '../user/factory';
import { hiddenCreators } from '../user/profileVisibility';
import { optionalVerifiedUserId } from '../auth/requireAuth';
import { createProductRedirectHandler } from '../shopping/productRedirect';
import { studioVideo } from '../pipeline/studioVideo';
import { publicImageUrl } from './publicMedia';
import { publicStashRateAllowed } from './routes';
import { StashError, uuid, type PublicCollection } from './contracts';
import { crawler } from './measurement';
import type { PublicStashService } from './service';

type Service = ReturnType<typeof createCollectionService>;
type Aggregate = NonNullable<Awaited<ReturnType<Service['getAggregate']>>>;
type Item = {
  id: string;
  name: string;
  price: string | null;
  merchant: string | null;
  availability?: string | null;
  image_url: string | null;
};

export function publishedTags(page: Aggregate) {
  return page.tags
    .filter(
      (tag) =>
        tag.collectionId === page.collection.id &&
        tag.tagStatus === 'published' &&
        tag.visibility === 'visible' &&
        !tag.deletedAt &&
        tag.includeInPublish &&
        tag.catalogProductId,
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

// Allow only public Studio photos in the same project in addition to the shared public media rules.
function image(raw: string | null | undefined) {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const prefix = base && base + '/storage/v1/object/public/creator-products/';
  if (prefix && raw?.startsWith(prefix) && /^[\w-]+\/[\w-]+\.jpg$/.test(raw.slice(prefix.length))) return raw;
  return publicImageUrl(raw);
}

export function projectCollection(page: Aggregate, catalog: Item[]) {
  const c = page.collection;
  const primary = page.media.find((m) => m.isPrimary);
  const video = studioVideo(primary?.canonicalUrl ?? primary?.sourceUrl);
  const items = new Map(catalog.map((row) => [row.id, row]));
  const products = publishedTags(page).flatMap((tag) => {
    const item = items.get(tag.catalogProductId!);
    if (!item) return [];
    return [
      {
        tagId: tag.id,
        productId: item.id,
        title: tag.nameSnapshot || item.name,
        image: image(tag.imageSnapshot) || image(item.image_url),
        merchant: item.merchant,
        availability: item.availability ?? null,
        price: item.price === '—' ? null : item.price,
      },
    ];
  });
  return {
    id: c.id,
    title: c.title || 'Collection',
    caption: c.caption,
    creator: {
      id: c.creatorId,
      name: c.creatorName,
      username: c.creatorUsername,
      avatar: image(c.creatorAvatar),
    },
    cover: image(c.heroThumbnailUrl) || (video ? null : products[0]?.image || null),
    video: video?.canonicalUrl ?? null,
    products,
    studio: c.originPlatform === 'collection',
  };
}
export function registerCollectionWeb(
  app: Express,
  db: SupabaseClient,
  stash: PublicStashService,
  html: string | null,
  escape: (text: string) => string,
) {
  const origin = process.env.PUBLIC_COLLECTION_ORIGIN || 'https://mystash.in';
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin) || new URL(origin).origin !== origin) {
    throw new Error('Invalid public collection origin');
  }
  const svc = createCollectionService(db);
  const users = createUserService(db);
  let redirect: ReturnType<typeof createProductRedirectHandler> | undefined;
  async function load(req: Request, visitor: boolean) {
    if (process.env.PUBLIC_COLLECTIONS_ENABLED === 'false') throw new StashError(404, 'Unavailable');
    const id = uuid(req.params.id);
    if (!(await publicStashRateAllowed(req))) throw new StashError(429, 'Try again');
    const page = await svc.getPublicAggregate(id);
    if (!page) throw new StashError(404, 'Unavailable');
    const viewer = visitor ? await optionalVerifiedUserId(req) : null;
    if (viewer && (await hiddenCreators(viewer)).has(page.collection.creatorId))
      throw new StashError(404, 'Unavailable');
    return page;
  }
  const status = (e: unknown) => (e instanceof StashError ? e.status : 503);
  const headers = {
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
  };
  app.get(['/collection/:id', '/collection/:id/sign-in'], async (req, res) => {
    res.set(headers);
    try {
      if (!html) throw new StashError(404, 'Unavailable');
      const page = await load(req, false);
      const c = page.collection;
      const creator = c.creatorUsername ? '@' + c.creatorUsername : c.creatorName || 'Mystash';
      const title = escape((c.title || 'Collection') + ' · ' + creator);
      const count = publishedTags(page).length;
      const description = escape(
        count + (count === 1 ? ' product' : ' products') + ' curated by ' + creator + ' on Mystash',
      );
      const canonical = origin + '/collection/' + c.id;
      const poster = escape(image(c.heroThumbnailUrl) || origin + '/public-stash-share.png');
      const head =
        '<title>' +
        title +
        '</title><meta property="og:title" content="' +
        title +
        '">' +
        '<meta name="description" content="' +
        description +
        '"><meta property="og:description" content="' +
        description +
        '">' +
        '<meta property="og:type" content="website"><meta property="og:url" content="' +
        canonical +
        '">' +
        '<meta property="og:image" content="' +
        poster +
        '"><link rel="canonical" href="' +
        canonical +
        '">' +
        '<meta name="twitter:card" content="summary_large_image">';
      res.type('html').send(
        html
          .replace(/<title>.*?<\/title>/is, '')
          .replace('</head>', () => head + '</head>')
          .replace(
            '</body>',
            () =>
              '<noscript><h1>' +
              title +
              '</h1><p>' +
              description +
              '</p>Enable JavaScript to shop.</noscript></body>',
          ),
      );
    } catch (e) {
      res
        .status(status(e))
        .type('html')
        .send(
          '<!doctype html><title>Collection unavailable</title><h1>Collection unavailable</h1><p>This collection may be private or no longer available.</p><a href="/">Mystash</a>',
        );
    }
  });
  app.get('/public-collections/:id', async (req, res) => {
    res.set(headers);
    try {
      const page = await load(req, true);
      const ids = [...new Set(publishedTags(page).map((t) => t.catalogProductId!))];
      const [items, more] = await Promise.all([
        ids.length
          ? db
              .from('catalog_products')
              .select('id,name,price,merchant,image_url,availability')
              .in('id', ids)
              .neq('status', 'HIDDEN')
          : { data: [], error: null },
        svc.listPublishedPublicByCreator(page.collection.creatorId, { limit: 5 }).catch(() => null),
      ]);
      if (items.error) throw items.error;
      const related = (more?.collections ?? [])
        .filter((row) => row.id !== page.collection.id)
        .slice(0, 4)
        .map((row) => ({ id: row.id, title: row.title || 'Collection', image: image(row.heroThumbnailUrl) }));
      res.json({ ...projectCollection(page, items.data ?? []), related } satisfies PublicCollection);
    } catch (e) {
      res.status(status(e)).json({ error: 'Collection unavailable' });
    }
  });
  app.post('/public-collections/:id/products/:tagId/outbound', async (req, res) => {
    res.set(headers);
    try {
      if (crawler(req) && !/^Mozilla.*WhatsApp/i.test(req.get('user-agent') ?? ''))
        throw new StashError(404, 'Unavailable');
      const page = await load(req, true);
      const tag = publishedTags(page).find((t) => t.id === uuid(req.params.tagId));
      if (!tag?.catalogProductId) throw new StashError(404, 'Unavailable');
      // Bind the request to the stored tag, never a client-selected offer, URL or owner.
      const query = {
        collectionId: page.collection.id,
        tagId: tag.id,
        platform: 'web',
        ...(page.collection.originPlatform === 'collection' ? { creatorOffer: '1' } : {}),
        ...(req.query.format === 'json' ? { format: 'json' } : {}),
        eventId: req.query.eventId,
      };
      Object.defineProperty(req, 'query', { value: query, configurable: true });
      req.params.id = tag.catalogProductId;
      delete req.headers['x-mystash-surface'];
      redirect ??= createProductRedirectHandler(db);
      await redirect(req, res);
    } catch (e) {
      if (!res.headersSent) res.status(status(e)).json({ error: 'Product unavailable' });
    }
  });

  // Handles are presentation only. Resolve aliases against the current owner.
  app.get(['/@:handle/collection/:id', '/@:handle/stash/:id'], async (req, res) => {
    res.set(headers);
    try {
      const id = uuid(req.params.id);
      const collection = req.path.split('/')[2] === 'collection';
      if (
        !collection &&
        (process.env.PUBLIC_STASH_ENABLED !== 'true' || !(await publicStashRateAllowed(req)))
      )
        throw new StashError(404, 'Unavailable');
      const handle = collection
        ? (await load(req, false)).collection.creatorUsername
        : (await stash.rpc<{ username: string }>('public_stash_summary', { p_public: id })).username;
      const requested = req.params.handle.toLowerCase();
      if (
        !handle ||
        (requested !== handle.toLowerCase() &&
          (await users.resolveUsernameRedirect(requested))?.toLowerCase() !== handle.toLowerCase())
      )
        throw new StashError(404, 'Unavailable');
      res.redirect(302, (collection ? '/collection/' : '/stash/') + id);
    } catch (e) {
      res.status(status(e)).send('Unavailable');
    }
  });
}
