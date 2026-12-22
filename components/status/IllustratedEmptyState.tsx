import { EmptyState } from '@/components/status/EmptyState';
import React, { useState } from 'react';
import { Image, type ImageSourcePropType, View, useWindowDimensions } from 'react-native';
import { artLayout, type ArtworkBounds } from '@/src/ui/artwork';
import { useThemeMode } from '@/contexts/ThemeContext';

type Props = {
  artwork: ImageSourcePropType;
  artworkBounds: ArtworkBounds;
  title: string;
  body: string;
  action: string;
  onAction: () => void;
  secondaryAction?: string;
  onSecondaryAction?: () => void;
  availableHeight?: number;
  compact?: boolean;
  variant?: 'page' | 'card';
};

/** Shared welcoming state: decorative art, readable copy and one clear next step. */
export function IllustratedEmptyState({artwork,artworkBounds,title,body,action,onAction,secondaryAction,onSecondaryAction,availableHeight,compact = availableHeight !== undefined,variant='page'}: Props) {
  const {tokens}=useThemeMode();
  const card=variant==='card';
  const {width,height,fontScale}=useWindowDimensions();
  const [measuredWidth,setMeasuredWidth]=useState<number|null>(null);
  const contentWidth=Math.max(1,Math.min(measuredWidth??width-tokens.space.md*4,width-tokens.space.md*2,480-tokens.space.md*2));
  const heroWidth=Math.min(contentWidth,card?228:300);
  const [copyHeight,setCopyHeight]=useState(0);
  const availableArt=availableHeight === undefined ? Infinity : Math.max(0, availableHeight-copyHeight);
  const heroHeight=Math.min(availableArt,heroWidth*artworkBounds.visHeight/artworkBounds.visWidth,height*(fontScale>1.3?0.2:0.28),card?164:240);
  const imageLayout=artLayout(artworkBounds,{width:heroWidth,height:heroHeight});
  return <EmptyState compact={compact} title={title} body={body} action={action} onAction={onAction}
    secondaryAction={secondaryAction} onSecondaryAction={onSecondaryAction}
    onLayout={event => {
      const layout=event.nativeEvent.layout;
      setMeasuredWidth(Math.max(1,layout.width-tokens.space.md*2));
      if (availableHeight !== undefined) setCopyHeight(Math.round(layout.height-heroHeight));
    }}
    artwork={<View pointerEvents="none" style={{width:heroWidth,height:heroHeight,flexShrink:0,overflow:'hidden'}}>
      <Image source={artwork} resizeMode="contain" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={imageLayout} />
    </View>}/>;
}
