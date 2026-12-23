import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';


import { HeaderGlow } from '@/components/chrome/HeaderGlow';
import { useThemeMode } from '@/contexts/ThemeContext';
import { STASH_HEADER } from '@/src/theme/tokens';
import { COLLECTION_SCROLL_HORIZONTAL_PADDING } from '@/src/ui/collectionLayout';

export function CollectionBanner({
  children,
  toolbar = false,
}: React.PropsWithChildren<{ toolbar?: boolean }>) {
  const { tokens } = useThemeMode();
  const gutter = COLLECTION_SCROLL_HORIZONTAL_PADDING;
  return (
    <LinearGradient
      colors={STASH_HEADER[tokens.mode].gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={
        !toolbar
          ? {
              overflow: 'hidden',
              marginHorizontal: -gutter,
              paddingHorizontal: gutter,
              paddingTop: tokens.space.xxs,
              paddingBottom: tokens.space.md,
              gap: tokens.space.md,
              borderBottomLeftRadius: tokens.radius.header,
              borderBottomRightRadius: tokens.radius.header,
            }
          : undefined
      }
    >
      <HeaderGlow slice={toolbar ? 'title' : 'banner'} />
      {children}
    </LinearGradient>
  );
}
