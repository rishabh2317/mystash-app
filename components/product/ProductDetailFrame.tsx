import React from 'react';
import {
  Animated,
  Platform,
  ScrollView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';
import { ProductShowcase } from './ProductShowcase';

type Props = Omit<React.ComponentProps<typeof ProductShowcase>, 'scrollY' | 'onTitleEdge' | 'children'> & {
  scrollRef?: React.RefObject<ScrollView | null>;
  onCollapse?: (collapsed: boolean) => void;
  summary?: React.ReactNode;
  children?: React.ReactNode;
  bottom?: number;
};

export function ProductDetailFrame({
  scrollRef,
  onCollapse,
  summary,
  children,
  bottom = 0,
  ...showcase
}: Props) {
  const { tokens } = useThemeMode();
  const scrollY = React.useRef(new Animated.Value(0)).current;
  const titleEdge = React.useRef(Infinity);
  const collapsed = React.useRef(false);
  const onScroll = React.useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: Platform.OS !== 'web',
        listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
          const next = event.nativeEvent.contentOffset.y > titleEdge.current;
          if (next !== collapsed.current) {
            collapsed.current = next;
            onCollapse?.(next);
          }
        },
      }),
    [scrollY, onCollapse],
  );
  return (
    <Animated.ScrollView
      ref={scrollRef}
      scrollEventThrottle={16}
      onScroll={onScroll}
      style={{ backgroundColor: tokens.color.canvasSoft }}
      contentContainerStyle={{
        paddingHorizontal: showcase.gutter,
        paddingBottom: bottom + tokens.space.xxl,
        gap: tokens.space.sectionGap,
      }}
      showsVerticalScrollIndicator={false}
    >
      <ProductShowcase
        {...showcase}
        key={showcase.page.productId}
        scrollY={scrollY}
        onTitleEdge={(edge) => {
          titleEdge.current = Math.max(0, edge);
        }}
      >
        {summary}
      </ProductShowcase>
      {children}
    </Animated.ScrollView>
  );
}
