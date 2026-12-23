import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { SkeletonStack } from '@/components/status/SkeletonStack';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { productPhotoHeight } from '@/src/ui/productFacts';

export function ProductPageSkeleton() {
  const tokens = useThemeTokens();
  const { width, height, fontScale } = useWindowDimensions();
  return (
    <SkeletonStack gap={0} style={{ flex: 1, overflow: 'hidden' }}>
      <SkeletonBlock height={productPhotoHeight(width, height, fontScale)} radius={0} />
      <View
        style={{
          marginTop: -tokens.radius.sheet,
          padding: tokens.space.md,
          gap: tokens.space.sm,
          backgroundColor: tokens.color.canvasSoft,
          borderTopLeftRadius: tokens.radius.sheet,
          borderTopRightRadius: tokens.radius.sheet,
        }}
      >
        <SkeletonBlock height={12} width="28%" />
        <SkeletonBlock height={20} width="85%" />
        <SkeletonBlock height={16} width="42%" />
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: tokens.space.sm,
              paddingVertical: tokens.space.xs,
            }}
          >
            <SkeletonBlock width={40} height={40} />
            <View style={{ flex: 1 }}>
              <SkeletonBlock width="65%" height={14} />
            </View>
            <SkeletonBlock width={56} height={16} />
          </View>
        ))}
      </View>
    </SkeletonStack>
  );
}
