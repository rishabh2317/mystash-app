import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View, type TextInput as NativeInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExploreArtwork } from './ExploreArtwork';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/TextInput';
import { useThemeMode } from '@/contexts/ThemeContext';
import { EXPLORE_SKY, STASH_HEADER } from '@/src/theme/tokens';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';
import { screenTitleStyle, typeStyle } from '@/src/theme/typography';

type Props = {
  value: string;
  editing: boolean;
  compact: boolean;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onSubmit: () => void;
  onClose: () => void;
};

export function ExploreHeader({ value, editing, compact, onChange, onFocus, onBlur, onSubmit, onClose }: Props) {
  const { tokens } = useThemeMode();
  const { space, radius } = tokens;
  const palette = STASH_HEADER[tokens.mode];
  const viewport = useWindowDimensions();
  const {width} = viewport;
  const {textWidth} = responsiveLayout(viewport);
  const { top } = useSafeAreaInsets();
  const reduced = usePrefersReducedMotion();
  const focused = useIsFocused();
  const input = useRef<NativeInput>(null);
  const expanded = useRef(new Animated.Value(compact ? 0 : 1)).current;
  const title = screenTitleStyle(tokens, width);

  useEffect(() => {
    const animation = Animated.timing(expanded, { toValue: compact ? 0 : 1, duration: reduced ? 0 : 180, useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [compact, expanded, reduced]);

  return <LinearGradient colors={EXPLORE_SKY[tokens.mode].sky} start={{x:0,y:0}} end={{x:1,y:0}}
    style={{overflow:'hidden', borderBottomLeftRadius:radius.header, borderBottomRightRadius:radius.header,
      paddingTop:top + space.xs, paddingHorizontal:space.screenGutter, paddingBottom:space.md}}>
    {focused && <StatusBar style="light" />}
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {opacity:expanded}]}>
      <ExploreArtwork top={top} width={width} />
    </Animated.View>
    <Animated.View style={{opacity:expanded,overflow:'hidden',height:Animated.multiply(expanded,title.lineHeight + space.md)}}>
      {/* Keep Android autosizing independent of the collapsing viewport. */}
      <View style={{height:title.lineHeight + space.md,flexShrink:0}}>
      <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[title, {color:tokens.immersive.text}]}>Explore</Text>
      </View>
    </Animated.View>
    <View style={{flexDirection:'row',alignItems:'center',backgroundColor:palette.search,borderRadius:radius.input}}>
      {editing || value ? <Pressable accessibilityRole="button" accessibilityLabel="Back to Explore"
        onPress={onClose} style={styles.target}><Ionicons name="arrow-back" size={ICON.card} color={palette.searchInk}/></Pressable>
        : <View style={styles.target}><Ionicons accessible={false} name="search-outline" size={ICON.card} color={palette.hint}/></View>}
      <TextInput ref={input} value={value} onChangeText={onChange} onFocus={onFocus} onBlur={onBlur}
        accessibilityLabel="Search products, creators and collections" placeholder="Search products, creators and collections"
        placeholderTextColor={palette.hint} returnKeyType="search" autoCorrect={false} autoCapitalize="none"
        autoComplete="off" onSubmitEditing={onSubmit}
        style={[typeStyle(tokens,'body'), !value && {fontSize: textWidth < 380 ? tokens.fontSize.caption : tokens.fontSize.body},
          {flex:1,minHeight:48,color:palette.searchInk,paddingVertical:space.xs}]}/>
      {!!value && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={styles.target}
        onPress={() => {onChange(''); input.current?.focus();}}>
        <Ionicons name="close-circle" size={ICON.toolbar} color={palette.hint}/>
      </Pressable>}
    </View>
  </LinearGradient>;
}

const styles = StyleSheet.create({
  target:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
});
