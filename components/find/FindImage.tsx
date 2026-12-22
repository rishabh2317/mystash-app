import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ProductPhoto } from '@/components/commerce/ProductPhoto';
import { Ionicons } from '@expo/vector-icons';
import { useThemeMode } from '@/contexts/ThemeContext';
import { safeFindUrl } from '@/src/ui/find';
export function FindImage({ url, cacheKey, style, fallback, placeholder = 'image-outline' }: { url: string | null; cacheKey: string; style: StyleProp<ViewStyle>; fallback?: React.ReactNode; placeholder?: React.ComponentProps<typeof Ionicons>['name'] }) {
  const { tokens } = useThemeMode(), source = safeFindUrl(url);
  return <View style={[{ backgroundColor: tokens.color.surfaceSubtle, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]} accessible={false}>
    <Ionicons name={placeholder} size={28} color={tokens.color.textMuted} />
    <ProductPhoto uri={source} identity={cacheKey} style={StyleSheet.absoluteFill} contentFit="cover"
      transition={tokens.motion.thumbnailFadeMs} accessible={false}
      fallback={fallback ? <View style={StyleSheet.absoluteFill}>{fallback}</View> : null}/>
  </View>;
}
