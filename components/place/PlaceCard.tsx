import { placeCredit } from '@/src/ui/placeCredit';
import { enqueueObservation } from '@/src/analytics/client';
import { useQualifiedExposure } from '@/src/analytics/hooks';
import React from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { PlaceSourceVideo, PlaceStashItem } from '@/src/types/placeStash';
import { placeCardView } from '@/src/ui/stashPlaces';
import { placeSourceVideos } from '@/src/ui/placeSourceVideo';
import { CARD_NAME_PROPS, PRODUCT_CARD_LAYOUT, gridCardLayout } from '@/src/ui/productCardLayout';
import { CardMediaActions } from '@/components/commerce/CardMediaActions';
import { PlaceImage } from './PlaceImage';
import { CardActionButton } from '@/components/ui/CardActionButton';

type Props = {
  allowVenuePhoto?:boolean;
  item: PlaceStashItem;
  sourceImageId?: string;
  onOpenImage?: (id: string) => void;
  importId?:string;
  leadId?:string;
  media?: React.ReactNode;
  mediaOverlay?:React.ReactNode;
  onPress?:()=>void;
  publicRead?:boolean;
  onSearch: (url: string) => void;
  onOpenSource?: (source: PlaceSourceVideo, sources?: PlaceSourceVideo[]) => void;
  onRemove?: () => void;
};

/** Product discovery-card geometry; no invented venue photos or destinations. */
export function PlaceCard({ allowVenuePhoto=false,item, sourceImageId, onOpenImage, importId, leadId, media, mediaOverlay, onPress, publicRead=false, onSearch, onOpenSource, onRemove }: Props) {
  const entityType=item.kind==='resolved'?'place':'place_save';
  const exposureRef=useQualifiedExposure('place.impression',entityType,publicRead?undefined:item.id);
  const { tokens } = useThemeMode();
  const view = placeCardView(item);
  const credit = item.kind === 'resolved' && placeCredit(item.provider);
  const sources = placeSourceVideos(item);
  const layout = gridCardLayout(tokens);
  const searchLabel = 'Search places';

  const searchAction = (
    <CardActionButton footer label={searchLabel} sources={[view.searchUrl]} icon="location-outline"
      accessibilityLabel={`${searchLabel}, ${view.name}`} onPress={() => {
        if (!publicRead) enqueueObservation('place.outbound_requested', entityType, item.id, 'stash', { destination_kind: 'search' });
        onSearch(view.searchUrl);
      }} />
  );
  const content = (
    <>
      {media != null ? <View style={[styles.media, layout.media]}>{media}</View> : <PlaceImage allowVenuePhoto={allowVenuePhoto} placeId={!publicRead&&item.kind==='resolved'?item.id:null}
        sourcePreview={publicRead?null:item.image?.kind==='source'||item.image?.kind==='frame'?item.image.url:null} importId={importId} leadId={!publicRead&&item.kind==='unresolved'?leadId ?? item.sources?.[0]?.contentSourcePlaceId:null} name={view.name} style={StyleSheet.absoluteFill}>
        {({ image, attribution }) => <>
          <View style={[styles.media, layout.media, { backgroundColor: tokens.color.surfaceSubtle }]}>
            {image}
            <CardMediaActions title={view.name} sourceImage={!sources.length && !!sourceImageId} onPlay={sources.length && onOpenSource ? () => onOpenSource(sources[0], sources) : sourceImageId && onOpenImage ? () => onOpenImage(sourceImageId) : undefined} onRemove={onRemove} />
            {mediaOverlay}
          </View>
          {attribution ? <View style={{paddingHorizontal: layout.body.paddingHorizontal}}>{attribution}</View> : attribution}
        </>}
      </PlaceImage>}
      <View style={[layout.body, { flexGrow: 1 }]}>
        <Text accessibilityRole="header" style={typeStyle(tokens, 'gridCardTitle')} {...CARD_NAME_PROPS}>{view.name}</Text>
        {view.location ? <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1} ellipsizeMode="tail">{view.location}</Text> : null}
        {credit ? <Text accessibilityRole="link" style={typeStyle(tokens, 'tileMeta')}
          onPress={event => {event.stopPropagation(); void Linking.openURL(credit.url);}}>{credit.label}</Text> : null}
        {view.categoryText ? <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={2}>{view.categoryText}</Text> : null}
      </View>
    </>
  );
  const Card=onPress?Pressable:View;
  return (
    <Card {...(onPress?{onPress,accessibilityRole:'button' as const,accessibilityLabel:`Open ${item.name}`}:{})} ref={exposureRef} collapsable={false} style={[styles.card, raisedCardChrome(tokens)]}>
      {content}
      {searchAction}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { width: '100%', flexGrow: 1 },
  media: { width: '100%', aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect, overflow: 'hidden' },
});
