import { ProductPhoto } from './ProductPhoto';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CardMediaFallback } from '@/components/ui/CardMediaFallback';
import { useThemeTokens } from '@/src/theme/useThemeTokens';

type Props = {
  fallback?: React.ReactNode;
  productId: string;
  uri: string | null | undefined;
  gallery?: readonly string[];
  alt: string;
  style?: object;
  contentFit?: 'cover' | 'contain';
};

export function ProductHeroImage({ productId, uri, gallery, alt, style, fallback, contentFit = 'contain' }: Props) {
  const tokens = useThemeTokens();
  return (
    <View style={[styles.wrap, { backgroundColor: tokens.mode === 'titanium' ? tokens.color.surfaceRaised : tokens.color.surfaceSubtle }, style]}>
      <ProductPhoto
        uri={uri ?? null} gallery={gallery} identity={productId}
        style={StyleSheet.absoluteFill}
        contentFit={contentFit}
        accessibilityLabel={alt}
        transition={200}
        fallback={fallback ?? <CardMediaFallback icon="bag-handle-outline" />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
  },
});
