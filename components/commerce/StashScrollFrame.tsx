import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Platform, StyleSheet, View, type FlatListProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeMode } from '@/contexts/ThemeContext';

type Geometry = {
  headerHeight: number;
  viewport: number;
  offset: Animated.Value;
  lastScrollY: React.RefObject<number>;
};
const ScrollGeometry = createContext<Geometry | null>(null);

export function StashScrollFrame({header, controls, children}: {
  header: React.ReactNode; controls: React.ReactNode; children: React.ReactNode;
}) {
  const {tokens} = useThemeMode();
  const {top} = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(0);
  const [controlsHeight, setControlsHeight] = useState(0);
  const [viewport, setViewport] = useState(0);
  const offset = useRef(new Animated.Value(0)).current;
  const lastScrollY = useRef(0);
  useEffect(() => {
    const listener = offset.addListener(({value}) => { lastScrollY.current = value; });
    return () => offset.removeListener(listener);
  }, [offset]);
  const geometry = useMemo(() => ({headerHeight, viewport, offset, lastScrollY}), [headerHeight, viewport, offset]);
  const translateY = offset.interpolate({
    inputRange: [0, Math.max(1, headerHeight)], outputRange: [0, -headerHeight], extrapolate: 'clamp',
  });

  return <View style={{flex:1, paddingTop:top}}>
    <View style={{flex:1, overflow:'hidden'}}>
      <Animated.View style={{position:'absolute', top:0, left:0, right:0, zIndex:1,
        backgroundColor:tokens.color.canvasSoft, transform:[{translateY}]}}>
        <View onLayout={e=>setHeaderHeight(e.nativeEvent.layout.height)}>{header}</View>
        <View onLayout={e=>setControlsHeight(e.nativeEvent.layout.height)}>{controls}</View>
      </Animated.View>
      <View style={{flex:1, marginTop:controlsHeight}} onLayout={e=>setViewport(e.nativeEvent.layout.height)}>
        <ScrollGeometry.Provider value={geometry}>{children}</ScrollGeometry.Provider>
      </View>
    </View>
  </View>;
}

// Only the scroll event is animated. Rows retain the caller's ordinary item type.
const AnimatedList = Animated.createAnimatedComponent(FlatList) as <T>(props: FlatListProps<T> & React.RefAttributes<FlatList<T>>) => React.ReactElement;

/** Reserve exactly the measured header height in each list. Even a single card
 * can scroll far enough to reveal the full viewport below the pinned controls. */
export function StashScrollList<T>(props: FlatListProps<T>) {
  const list = useRef<FlatList<T>>(null);
  const geometry = useContext(ScrollGeometry);
  const offset = geometry?.offset;
  // A newly mounted tab inherits the header position, never the previous grid's row depth.
  const [start] = useState(() => ({
    x: 0, y: geometry ? Math.min(geometry.headerHeight, Math.max(0, geometry.lastScrollY.current)) : 0,
  }));
  useLayoutEffect(() => {
    offset?.setValue(start.y);
    // React Native Web does not apply the native initial contentOffset prop.
    if (Platform.OS === 'web' && start.y > 0) list.current?.scrollToOffset({offset:start.y, animated:false});
  }, [offset, start]);
  const onScroll = useMemo(() => offset && Animated.event(
    [{nativeEvent:{contentOffset:{y:offset}}}], {useNativeDriver:Platform.OS !== 'web'}
  ), [offset]);
  if (!geometry) return <FlatList {...props}/>;
  const {headerHeight, viewport} = geometry;
  const padding = StyleSheet.flatten(props.contentContainerStyle)?.paddingTop ?? 0;
  const refreshControl = props.refreshControl && React.cloneElement(props.refreshControl, {progressViewOffset: headerHeight});
  return <AnimatedList<T> keyboardShouldPersistTaps="handled" {...props} ref={list} contentOffset={start} refreshControl={refreshControl} onScroll={onScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="never"
    contentContainerStyle={[props.contentContainerStyle,{paddingTop:headerHeight + Number(padding), minHeight:viewport + headerHeight}]}/>;
}

export function StashStaticContent({children}: {children:React.ReactNode}) {
  return <StashScrollList data={[]} renderItem={()=>null} ListEmptyComponent={<>{children}</>}/>;
}
