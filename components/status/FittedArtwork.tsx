import React, { useState } from 'react';
import { Image, type ImageSourcePropType, View } from 'react-native';
import { artLayout, type ArtworkBounds } from '@/src/ui/artwork';

/** Let the copy and actions take their natural height before sizing the illustration. */
export function FittedArtwork({ source, bounds, maxHeight = 200 }: {
  source: ImageSourcePropType; bounds?: ArtworkBounds; maxHeight?: number;
}) {
  const [box, setBox] = useState({width: 0, height: 0});
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={{height: maxHeight, flexShrink: 1, width: '100%', overflow: 'hidden'}}
    onLayout={({nativeEvent: {layout: {width, height}}}) =>
      setBox(old => old.width === width && old.height === height ? old : {width, height})}>
    <Image source={source} accessible={false} resizeMode="contain"
      style={bounds ? artLayout(bounds, box) : {height: '100%', width: '100%'}} />
  </View>;
}
