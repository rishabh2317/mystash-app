import React, { useEffect, useRef, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { ShoppingOptionsSheet } from '@/components/commerce/ShoppingOptionsSheet';
import { CompactActionButton } from '@/components/ui/CompactActionButton';
import { FailureState } from '@/components/status/FailureState';
import { loadShopOptions, resolveShopOption, type ShopOptions } from '@/src/public-stash/shopping';
import type { StashItem } from '@/src/services/publicStashApi';
import { merchantBrowserPath } from '@/src/ui/merchantBrowser';
import { appAlerts } from '@/src/ui/appAlert';

export function PublicBuySheet({
  stash,
  item,
  preview,
  visitor,
  onClose,
}: {
  stash: string;
  item: StashItem;
  preview: boolean;
  visitor: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [options, setOptions] = useState<ShopOptions>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [pending, setPending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const opening = useRef(false);
  const { id, namespace } = item;
  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setFailed(false);
    void loadShopOptions(stash, { id, namespace }, visitor, request.signal, preview)
      .then((value) => {
        if (!request.signal.aborted) setOptions(value);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    return () => request.abort();
  }, [stash, id, namespace, visitor, preview, attempt]);

  function close() {
    controller.current?.abort();
    onClose();
  }
  async function open(offerId?: string) {
    const signal = controller.current?.signal;
    if (!options || opening.current || !signal || signal.aborted) return;
    opening.current = true;
    setPending(true);
    try {
      const result = await resolveShopOption(options, offerId, signal);
      if (signal.aborted) return;
      if (!result?.url) throw Error('Unavailable');
      close();
      router.push(merchantBrowserPath(result.url, result.merchantName) as Href);
    } catch {
      if (!signal.aborted) appAlerts.alert('Shopping', 'This link is unavailable. Try another option.');
    } finally {
      opening.current = false;
      if (!signal.aborted) setPending(false);
    }
  }
  return (
    <ShoppingOptionsSheet
      title={item.title}
      imageUrl={item.image}
      disabled={pending}
      loading={!options && !failed}
      offers={options?.offers.map((offer) => ({ ...offer, freshness: 'stored' as const })) ?? []}
      onClose={close}
      onOfferPress={(offerId) => void open(offerId)}
      emptyAction={
        failed ? (
          <FailureState
            variant="inline"
            title="Couldn’t load buy options"
            onRetry={() => retry((value) => value + 1)}
          />
        ) : options?.discovery ? (
          <CompactActionButton
            label={options.discoveryLabel || 'Search for this product'}
            pending={pending}
            disabled={pending}
            onPress={() => void open()}
          />
        ) : undefined
      }
    />
  );
}
