import { listingUnavailable, PRODUCT_PAGE_COPY } from '@/src/ui/productPage';
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/contexts/AuthContext';
import { PublicAppActions } from '@/components/public-stash/PublicAppActions';
import { publicStashRequest } from '@/src/services/publicStashApi';
import { collectionPath, shareCollection } from '@/src/services/shareLinks';
import { useRecordCollectionView } from '@/src/services/collectionViewTracking';
import { useCollectionEngagement, useEngagementSnapshot } from '@/src/services/collectionEngagement';
import { useQualifiedExposure } from '@/src/analytics/hooks';
import { recordOnce } from '@/src/analytics/client';
import { newEventId } from '@/src/services/newEventId';
import { getYouTubeThumbnailUrl } from '@/src/utils/videoUtils';
import { UUID } from '@/backend/src/analytics/contracts';
import type { PublicCollection } from '@/backend/src/public-stash/contracts';
import './collection.css';

type Product = PublicCollection['products'][number];

function Picture({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? (
    <img alt="" src={url} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  ) : (
    <span className="mc-bag">
      <Ionicons name="bag-handle-outline" size={24} color="var(--accent)" />
    </span>
  );
}

function Offer({ item, id }: { item: Product; id: string }) {
  const ref = useQualifiedExposure('product.impression', 'product', item.productId, {
    namespace: 'catalog',
    collection_id: id,
    surface: 'collection',
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const unavailable = listingUnavailable(item.availability);
  const action = unavailable ? PRODUCT_PAGE_COPY.viewListing : PRODUCT_PAGE_COPY.buy;
  const opening = useRef(false);
  const { user } = useAuth();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function buy() {
    if (opening.current) return;
    opening.current = true;
    setPending(true);
    setError(false);
    try {
      const eventId = newEventId();
      controller.current = new AbortController();
      recordOnce('product.opened', 'product', item.productId, 'collection', {
        namespace: 'catalog',
        collection_id: id,
      });
      const result = await publicStashRequest<{ url: string }>(
        '/public-collections/' + id + '/products/' + item.tagId + '/outbound?format=json&eventId=' + eventId,
        { method: 'POST', signal: controller.current.signal, headers: { 'x-mystash-outbound-id': eventId } },
        user?.id ?? null,
      );
      if (!/^https?:\/\//i.test(result.url)) throw Error();
      if (!controller.current.signal.aborted) window.location.assign(result.url);
    } catch {
      setError(true);
    } finally {
      opening.current = false;
      setPending(false);
    }
  }
  return (
    <View ref={ref} collapsable={false}>
      <article className="mc-item">
        <div className="mc-picture">
          <Picture url={item.image} />
        </div>
        <div className="mc-info">
          {item.merchant && <small>{item.merchant}</small>}
          <h3>{item.title}</h3>
          <div className="mc-buy">
            <strong>{unavailable ? 'Out of stock' : item.price || 'See store price'}</strong>
            <button aria-label={action + ' ' + item.title} onClick={buy} disabled={pending}>
              {pending ? 'Opening…' : action + ' ↗'}
            </button>
          </div>
          {error && <p role="alert">Link unavailable. Refresh this collection or try again later.</p>}
        </div>
      </article>
    </View>
  );
}

function source() {
  try {
    const host = new URL(document.referrer).hostname;
    if (/(^|\.)instagram\.com$/.test(host)) return 'collection_web_instagram';
    if (/(^|\.)whatsapp\.com$/.test(host)) return 'collection_web_whatsapp';
    return host === location.hostname ? 'collection_web_internal' : 'collection_web_referral';
  } catch {
    return 'collection_web_direct';
  }
}

function CollectionTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [title, expanded]);
  return (
    <>
      <h1 id="collection-heading" ref={ref} className={expanded ? '' : 'mc-clamp'}>
        {title}
      </h1>
      {(clipped || expanded) && (
        <button
          className="mc-expand"
          aria-controls="collection-heading"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </>
  );
}

function Collection({ page }: { page: PublicCollection }) {
  const { creator, title, video, products, id } = page;
  const { user, emailVerified } = useAuth();
  const { saves } = useCollectionEngagement();
  const saved = useEngagementSnapshot(saves, id);
  const [message, setMessage] = useState('');
  const path = collectionPath(id);
  useRecordCollectionView({ collectionId: id, creatorId: creator.id, surface: source() });
  const poster = (video && getYouTubeThumbnailUrl(video, 'high')) || page.cover;
  const handle = creator.username ? '@' + creator.username : creator.name || 'Creator';
  async function share() {
    try {
      let copied = false;
      if (
        await shareCollection({
          collectionId: id,
          title,
          creatorId: creator.id,
          surface: 'collection_web',
          onCopied: () => {
            copied = true;
          },
        })
      )
        setMessage(copied ? 'Link copied' : 'Share sheet closed');
    } catch {
      setMessage('Copy this link from your address bar to share.');
    }
  }
  function save() {
    if (!saves || !user || !emailVerified) {
      window.location.assign(path + '/sign-in');
      return;
    }
    void saves.set(id, !saved.active, creator.id);
  }
  return (
    <main className="mc">
      <header>
        <a className="mc-logo" href="/">
          <img src="/home/media/favicon-orb.png" alt="" />
          mystash
        </a>
        <div className="mc-actions">
          <button
            aria-pressed={!!saved.active}
            disabled={!!user && emailVerified && saved.pending}
            onClick={save}
          >
            <Ionicons name={saved.active ? 'bookmark' : 'bookmark-outline'} color="var(--ink)" size={17} />
            {saved.active ? 'Saved' : 'Save'}
          </button>
          <button onClick={share}>
            <Ionicons name="share-outline" color="var(--ink)" size={18} />
            Share
          </button>
        </div>
      </header>
      {message && <small role="status">{message}</small>}
      <div className="mc-grid">
        <section>
          <a
            className="mc-author"
            href={creator.username ? '/creator/' + encodeURIComponent(creator.username) : undefined}
          >
            {creator.avatar && <img src={creator.avatar} alt="" />}
            {handle}
          </a>
          <CollectionTitle title={title} />
          {page.caption && <p className="mc-caption">{page.caption}</p>}
          {video ? (
            <a className="mc-poster" href={video} target="_blank" rel="noreferrer">
              <Picture url={poster} />
              <span>▶ &nbsp; Watch on {video.includes('youtube.com/') ? 'YouTube' : 'Instagram'} ↗</span>
            </a>
          ) : (
            poster && (
              <div className="mc-poster mc-cover">
                <Picture url={poster} />
              </div>
            )
          )}
        </section>
        <section>
          <h2>
            {products.length} {products.length === 1 ? 'product' : 'products'}
          </h2>
          {page.studio && (
            <p className="mc-disclosure">
              The creator may earn a commission when you buy through these links.
            </p>
          )}
          {!products.length && <p>Products are currently unavailable.</p>}
          {products.map((item) => (
            <Offer key={item.tagId} item={item} id={id} />
          ))}
        </section>
      </div>
      {!!page.related.length && (
        <section className="mc-more">
          <h2>More from {handle}</h2>
          <div>
            {page.related.map((row) => (
              <a href={collectionPath(row.id)} key={row.id}>
                <div className="mc-picture">
                  <Picture url={row.image} />
                </div>
                {row.title}
              </a>
            ))}
          </div>
        </section>
      )}
      <footer>
        <PublicAppActions path={path} />
      </footer>
    </main>
  );
}

function Load({ id }: { id: string }) {
  const [page, setPage] = useState<PublicCollection | null>(null);
  const [error, setError] = useState(false);
  const { user, loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    const controller = new AbortController();
    if (!UUID.test(id)) {
      setError(true);
      return;
    }
    void publicStashRequest<PublicCollection>(
      '/public-collections/' + id,
      { signal: controller.signal },
      user?.id ?? null,
    )
      .then((data) => {
        if (!controller.signal.aborted) setPage(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [id, loading, user?.id]);
  if (!page)
    return (
      <main className="mc">
        <h2 role="status">{error ? 'Collection unavailable' : 'Loading collection…'}</h2>
        {error && <button onClick={() => location.reload()}>Try again</button>}
      </main>
    );
  return <Collection page={page} />;
}
export default function PublicCollectionScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const { user } = useAuth();
  return (
    <div className="mc-scroll">
      <Load key={collectionId + (user?.id ?? 'guest')} id={collectionId} />
    </div>
  );
}
