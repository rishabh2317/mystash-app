import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { ProductHeroImage } from '@/components/commerce/ProductHeroImage';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { CATALOG_IMAGE_PLACEHOLDER } from '@/src/types/catalogProduct';
import type { ProductSummary } from '@/src/ui/productFacts';

export function useProductScrollTitle(page?: ProductSummary | null, capture?: React.ReactNode) {
  const { tokens } = useThemeMode();
  const [collapsed, setCollapsed] = useState(false);
  const onCollapse = useCallback((value: boolean) => setCollapsed(value), []);
  useEffect(() => setCollapsed(false), [page?.productId]);
  const uri =
    page &&
    [page.heroImage, ...page.galleryImages].find((value) => value && value !== CATALOG_IMAGE_PLACEHOLDER);
  const titleContent =
    collapsed && page ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm }}>
        {uri || capture ? (
          <View style={{ width: 32, height: 32, borderRadius: tokens.radius.sm, overflow: 'hidden' }}>
            {uri ? (
              <ProductHeroImage
                productId={page.productId}
                uri={uri}
                fallback={capture ?? undefined}
                alt=""
                contentFit="contain"
                style={{ width: 32, height: 32, borderRadius: tokens.radius.sm }}
              />
            ) : (
              capture
            )}
          </View>
        ) : null}
        <Text numberOfLines={1} style={[typeStyle(tokens, 'tileTitle'), { flex: 1 }]}>
          {page.title}
        </Text>
      </View>
    ) : undefined;
  return { titleContent, onCollapse };
}
