import React from 'react';

import { CollectionTile } from '@/components/collection/CollectionTile';
import { useCollectionSaveHandler } from '@/src/services/collectionSaveOrchestration';
import type { CollectionViewModel } from '@/src/types/collection';

type Props = {
  collection: CollectionViewModel;
  onPress: (collection: CollectionViewModel) => void;
  aspectRatio?: number;
  flush?: boolean;
};

/**
 * Public-profile collection cell: product-count overlay + real Save / Unsave
 * (same auth-gated engagement path as reel / collection save).
 */
export function PublicCollectionTile({ collection, onPress, aspectRatio, flush }: Props) {
  const {isSaved, savePending, onSavePress} = useCollectionSaveHandler({
    collectionId: collection.collectionId, creatorId: collection.creator.id,
  });

  return (
    <CollectionTile
      collection={collection}
      variant="public"
      aspectRatio={aspectRatio}
      flush={flush}
      onPress={onPress}
      isSaved={isSaved}
      savePending={savePending}
      onSavePress={() => void onSavePress()}
    />
  );
}
