import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { ExpandableText } from '@/components/ui/ExpandableText';
import { CollectionSourceLink } from './CollectionMediaReference';
import type { CollectionMediaReferenceModel } from '@/src/ui/collectionLayout';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_HEADER } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import { COLLECTION_SECTION_COPY, collectionMetaItems } from '@/src/ui/collectionSections';

type Props = {
  collection: CollectionDetailViewModel;
  media: CollectionMediaReferenceModel | null;
};

/** Lines of the collection title shown before the expand toggle appears. */
const TITLE_COLLAPSED_LINES = 3;

/**
 * Collection title, metadata and source link beside the preview.
 * Curator credit lives below the media tile so the curated work leads.
 */
export function CollectionHero({ collection, media }: Props) {
  const { tokens } = useThemeMode();
  const title = collection.title?.trim() || 'Collection';
  const metaItems = collectionMetaItems(collection);

  return (
    <View style={{ flex: 1, minWidth: 0, gap: tokens.space.md, justifyContent: 'center' }}>
      <ExpandableText
        text={title}
        collapsedLines={TITLE_COLLAPSED_LINES}
        accessibilityRole="header"
        expandLabel={COLLECTION_SECTION_COPY.showMore}
        collapseLabel={COLLECTION_SECTION_COPY.showLess}
        toggleColor={FIND_HEADER.accent}
        style={[typeStyle(tokens, 'identityTitle'), { color: FIND_HEADER.text }]}
      />

      <View style={{ gap: tokens.space.xs }}>
        {metaItems.map((item) => (
          <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs }}>
            <Ionicons name={item.icon} size={ICON.compact} color={FIND_HEADER.accent} />
            <Text style={[typeStyle(tokens, 'caption'), { flexShrink: 1, color: FIND_HEADER.muted }]}>
              {item.label}
            </Text>
          </View>
        ))}
      </View>
      {media ? <CollectionSourceLink media={media} /> : null}
    </View>
  );
}
