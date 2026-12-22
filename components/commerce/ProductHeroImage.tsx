import { ProductPhoto } from './ProductPhoto';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CATALOG_IMAGE_PLACEHOLDER } from '@/src/types/catalogProduct';

type Props = {
  allowPlaceholder?: boolean;
  fallback?: React.ReactNode;
  productId: string;
  uri: string | null | undefined;
  gallery?: readonly string[];
  alt: string;
  style?: object;
  contentFit?: 'cover' | 'contain';
};

export function ProductHeroImage({ productId, uri, gallery, alt, style, fallback, allowPlaceholder=true, contentFit = 'cover' }: Props) {
  const source = uri && uri.startsWith('http') ? uri : allowPlaceholder ? CATALOG_IMAGE_PLACEHOLDER : null;
  return (
    <View style={[styles.wrap, style]}>
      {source || gallery?.length ? <ProductPhoto
        uri={source} gallery={gallery} identity={productId}
        style={StyleSheet.absoluteFill}
        contentFit={contentFit}
        accessibilityLabel={alt}
        transition={200}
        fallback={fallback}
      /> : fallback}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: 'rgba(128,128,128,0.15)',
  },
});
