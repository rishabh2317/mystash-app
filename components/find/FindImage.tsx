import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ProductPhoto } from '@/components/commerce/ProductPhoto';
import { CardMediaFallback } from '@/components/ui/CardMediaFallback';
import { useThemeMode } from '@/contexts/ThemeContext';
import { safeFindUrl } from '@/src/ui/find';
export function FindImage({ url, cacheKey, style, fallback }: { url: string | null; cacheKey: string; style: StyleProp<ViewStyle>; fallback?: React.ReactNode }) {
  const { tokens } = useThemeMode(), source = safeFindUrl(url);
  return <View style={[{ backgroundColor: tokens.color.surfaceSubtle, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]} accessible={false}>
    <ProductPhoto uri={source} identity={cacheKey} style={StyleSheet.absoluteFill} contentFit="cover"
      transition={tokens.motion.thumbnailFadeMs} accessible={false}
      fallback={fallback ? <View style={StyleSheet.absoluteFill}>{fallback}</View> : <CardMediaFallback icon="bag-handle-outline" />}/>
  </View>;
}
