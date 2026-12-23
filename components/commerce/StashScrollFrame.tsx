import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Platform, StyleSheet, View, type FlatListProps } from 'react-native';
import {StatusBar} from 'expo-status-bar';
import {useIsFocused} from '@react-navigation/native';
import { MyStashGlass } from './MyStashGlass';
import {myStashChrome, STASH_HEADER} from '@/src/theme/tokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeMode } from '@/contexts/ThemeContext';

type Geometry = {
  headerHeight: number;
  viewport: number;
  offset: Animated.Value;
  lastScrollY: React.RefObject<number>;
};
const ScrollGeometry = createContext<Geometry | null>(null);

export function StashScrollFrame({header, search, saved, controls, children, pinnedToolbar, scrollKey, initialOffset = 0}: {
  scrollKey?: string; initialOffset?: number;
  header: React.ReactNode; search?: React.ReactNode; saved?: React.ReactNode; pinnedToolbar?: React.ReactNode;
  controls: React.ReactNode; children: React.ReactNode;
}) {
  const {tokens} = useThemeMode();
  const {top} = useSafeAreaInsets();
  const focused = useIsFocused();
  const palette = STASH_HEADER[tokens.mode];
  const chrome = myStashChrome(tokens);
  const headerBase = pinnedToolbar ? palette.gradient[0] : chrome.base;
  const [titleHeight,setTitleHeight] = useState(0);
  const [searchHeight,setSearchHeight] = useState(0);
  const [savedHeight,setSavedHeight] = useState(0);
  const headerHeight = titleHeight + savedHeight;
  const [controlsHeight, setControlsHeight] = useState(0);
  const [viewport, setViewport] = useState(0);
  // Mount the new tab's header at its saved position in the same render as
  // its list. Subsequent scroll events drive this value on the UI thread.
  const offset = useMemo(() => new Animated.Value(initialOffset), [scrollKey]);
  const lastScrollY = useRef(0);
  useEffect(() => {
    const listener = offset.addListener(({value}) => { lastScrollY.current = value; });
    return () => offset.removeListener(listener);
  }, [offset]);
  const geometry = useMemo(() => ({headerHeight, viewport, offset, lastScrollY}), [headerHeight, viewport, offset]);
  const translateY = offset.interpolate({
    inputRange: [0, Math.max(1, headerHeight)], outputRange: [0, -headerHeight], extrapolate: 'clamp',
  });

  const pinSearch = offset.interpolate({
    inputRange:[titleHeight, titleHeight + Math.max(1,savedHeight)],
    outputRange:[0,savedHeight], extrapolate:'clamp',
  });
  const pinBackground = offset.interpolate({
    inputRange:[titleHeight, titleHeight + Math.max(1,savedHeight/3)],
    outputRange:[0,1], extrapolate:'clamp',
  });
  // Keep the scrollable controls clipped below the system icons. The status
  // bar shows the matching slice of the gradient until search pins.
  const lighting = <MyStashGlass />;
  return <View style={{flex:1,backgroundColor:headerBase}}>
    {focused && <StatusBar style={pinnedToolbar && tokens.mode === 'titanium' ? 'dark' : 'light'}/>}
    {pinnedToolbar ?? (top > 0 && <View pointerEvents="none" style={{height:top,overflow:'hidden'}}>
      <Animated.View style={{height:top + headerHeight + searchHeight,transform:[{translateY}]}}>
        {lighting}
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill,{backgroundColor:headerBase,opacity:pinBackground}]}/>
    </View>)}
    <View style={{flex:1,overflow:'hidden',backgroundColor:tokens.color.canvasSoft}}>
      <Animated.View style={{position:'absolute', top:0, left:0, right:0, zIndex:1,
        backgroundColor:tokens.color.canvasSoft, transform:[{translateY}]}}>
        <View>
          {!pinnedToolbar && <View pointerEvents="none" style={[StyleSheet.absoluteFill,{overflow:'hidden',
            borderBottomLeftRadius:tokens.radius.header,borderBottomRightRadius:tokens.radius.header}]}>
            <View style={[StyleSheet.absoluteFill,{top:-top}]}>{lighting}</View>
          </View>}
          <View onLayout={e=>setTitleHeight(e.nativeEvent.layout.height)}>{header}</View>
          <Animated.View onLayout={e=>setSearchHeight(e.nativeEvent.layout.height)} style={{zIndex:2,transform:[{translateY:pinSearch}]}}>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:headerBase,opacity:pinBackground}]}/>
            {search}
          </Animated.View>
          <View onLayout={e=>setSavedHeight(e.nativeEvent.layout.height)}>{saved}</View>
        </View>
        <View onLayout={e=>setControlsHeight(e.nativeEvent.layout.height)}>{controls}</View>
      </Animated.View>
      <View style={{flex:1, marginTop:controlsHeight + searchHeight}} onLayout={e=>setViewport(e.nativeEvent.layout.height)}>
        <ScrollGeometry.Provider value={geometry}>{children}</ScrollGeometry.Provider>
      </View>
    </View>
  </View>;
}

// Only the scroll event is animated. Rows retain the caller's ordinary item type.
const AnimatedList = Animated.createAnimatedComponent(FlatList) as <T>(props: FlatListProps<T> & React.RefAttributes<FlatList<T>>) => React.ReactElement;

/** Reserve exactly the measured header height in each list. Even a single card
 * can scroll far enough to reveal the full viewport below the pinned controls. */
export function StashScrollList<T>({inactive,restoreOffset,rememberOffset,...props}: FlatListProps<T> & {inactive?:boolean;restoreOffset?:number; rememberOffset?:(y:number)=>void}) {
  const list = useRef<FlatList<T>>(null);
  const geometry = useContext(ScrollGeometry);
  const offset = inactive ? undefined : geometry?.offset;
  // A newly mounted tab inherits the header position, never the previous grid's row depth.
  const [start] = useState(() => ({
    x: 0, y: restoreOffset ?? (geometry ? Math.min(geometry.headerHeight, Math.max(0, geometry.lastScrollY.current)) : 0),
  }));
  useLayoutEffect(() => {
    if (!offset) return;
    offset.setValue(restoreOffset ?? start.y);
    // React Native Web does not apply the native initial contentOffset prop.
    if (Platform.OS === 'web' && start.y > 0) list.current?.scrollToOffset({offset:start.y, animated:false});
  }, [offset, start]);
  // Track actual list events only. Resetting the shared header animation on
  // the next tab must never overwrite the outgoing list's saved position.
  const onScroll = useMemo(() => offset && Animated.event(
    [{nativeEvent:{contentOffset:{y:offset}}}], {
      useNativeDriver:Platform.OS !== 'web',
      ...(rememberOffset ? {listener: (event: {nativeEvent:{contentOffset:{y:number}}}) =>
        rememberOffset(event.nativeEvent.contentOffset.y)} : {}),
    }
  ), [offset, rememberOffset]);
  const pendingOffset = useRef(restoreOffset);
  const restoreOnLayout = (width:number,height:number) => {
    props.onContentSizeChange?.(width,height);
    const y=pendingOffset.current;
    if (y && height>0 && list.current) {
      pendingOffset.current=undefined;
      list.current.scrollToOffset({offset:y, animated:false});
    }
  };
  if (!geometry) return <FlatList {...props}/>;
  const {headerHeight, viewport} = geometry;
  const padding = StyleSheet.flatten(props.contentContainerStyle)?.paddingTop ?? 0;
  const refreshControl = props.refreshControl && React.cloneElement(props.refreshControl, {progressViewOffset: headerHeight});
  return <AnimatedList<T> keyboardShouldPersistTaps="handled" {...props} ref={list} onContentSizeChange={restoreOffset ? restoreOnLayout : props.onContentSizeChange} contentOffset={start} refreshControl={refreshControl} onScroll={onScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="never"
    contentContainerStyle={[props.contentContainerStyle,{paddingTop:headerHeight + Number(padding), minHeight:viewport + headerHeight}]}/>;
}

export function StashStaticContent({children}: {children:React.ReactNode}) {
  return <StashScrollList data={[]} renderItem={()=>null} ListEmptyComponent={<>{children}</>}/>;
}
