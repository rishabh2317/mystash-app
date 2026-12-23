import { responsiveLayout } from '@/src/theme/responsive';
import React, { useEffect, useState } from 'react';
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ActionButton } from '@/components/ui/ActionButton';
import { BUTTON, ICON } from '@/src/theme/controls';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { art, FindScene, StashScene, WatchScene, Wordmark } from './Scenes';

const pages = [
  {title:'Find what caught your eye.', body:'Share a video or add a photo. Mystash finds the products and places in it.', scene:FindScene, description:'A sample One8 shoe Reel is shared to Mystash, then the identified Cover Drive 18 Pro shoe appears.'},
  {title:'Keep it in your Stash.', body:'Your Finds are saved automatically. Your Stash stays private until you choose what to share.', scene:StashScene, description:'A saved shoe opens three sample buying options. Flipkart has the lowest sample price at 6,499 rupees.'},
  {title:'Discover through creators.', body:'Watch creator posts and explore the products they feature.', scene:WatchScene, description:'A creator shows a laptop. Shop this post reveals three featured products.'},
] as const;
export type WelcomeDestination = 'find' | 'watch' | 'link' | 'photo';

export function Welcome({onFinish}: {onFinish(destination:WelcomeDestination):void}) {
  const {tokens}=useThemeMode();
  const viewport = useWindowDimensions();
  const {width,height} = viewport;
  const {compact, stack} = responsiveLayout(viewport);
  const [page,setPage]=useState(0);
  const back = () => setPage(Math.max(0, page - 1));
  const finish = () => onFinish('find');
  const next = () => page === pages.length - 1 ? finish() : setPage(page + 1);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 0) return false;
      setPage(page - 1);
      return true;
    });
    return () => sub.remove();
  }, [page]);
  const item=pages[page], Scene=item.scene;
  const {color, space, radius} = tokens;
  const last = page === pages.length - 1;
  const size = Math.min(width - 2 * space.screenGutter, 410, Math.max(240, height * (stack ? 0.34 : 0.46)));
  return (
    <LinearGradient colors={[color.canvas, color.primarySurface, color.canvas]}
      locations={[0, 0.36, 0.78]} style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <View style={[styles.column, {paddingHorizontal: space.screenGutter, paddingVertical: space.xs}]}>
          <View style={[styles.row, {gap: space.xs, minHeight: BUTTON.touchTarget}]}>
            <Image source={art.orb} style={{width: ICON.empty, height: ICON.empty}} accessible={false} />
            <Wordmark color={color.text} />
            <View style={styles.flex} />
            {!last && <ActionButton label="Skip" variant="quiet" onPress={finish} />}
          </View>
          <View style={[styles.row, {gap: space.xxs, marginVertical: space.xs}]} accessible
            accessibilityRole="progressbar" accessibilityLabel={`Page ${page + 1} of ${pages.length}`}
            accessibilityValue={{min: 1, max: pages.length, now: page + 1}}>
            {pages.map((p,i) => <View key={p.title} style={{flex: 1, height: space.xxs,
              borderRadius: radius.pill, backgroundColor: i <= page ? color.primary : color.border}} />)}
          </View>
          <ScrollView key={page} showsVerticalScrollIndicator={false}
            contentContainerStyle={{flexGrow: 1, justifyContent: 'center', gap: space.lg, paddingVertical: space.md}}>
            <View accessible accessibilityRole="image" accessibilityLabel={item.description}>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Scene size={size} />
              </View>
            </View>
            <View style={{gap: space.sm, paddingHorizontal: space.xs}}>
              <Text accessibilityRole="header" accessibilityLiveRegion="polite"
                style={typeStyle(tokens, compact || width < 380 ? 'emptyTitle' : 'displayTitle')}>
                {item.title}
              </Text>
              <Text style={typeStyle(tokens,'bodyMuted')}>{item.body}</Text>
            </View>
            <View style={[StyleSheet.absoluteFill, styles.row]} pointerEvents="box-none">
              <Pressable style={styles.zone} accessible={page > 0} accessibilityRole="button"
                accessibilityLabel="Previous page" onPress={back} onLongPress={finish} />
              <Pressable style={styles.zone} accessibilityRole="button"
                accessibilityLabel={last ? 'Start a Find' : 'Next page'}
                accessibilityHint="Long press to skip the tour"
                accessibilityActions={[{name: 'skip', label: 'Skip tour'}]}
                onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'skip') finish(); }}
                onPress={next} onLongPress={finish} />
            </View>
          </ScrollView>
          <View style={[styles.row, {gap: space.sm, paddingVertical: space.xs}]}>
            {page > 0 && <ActionButton label="Back" variant="quiet" onPress={back} />}
            <View style={styles.flex}>
              <ActionButton label={last ? 'Start a Find' : 'Next'} trailingIcon={stack ? undefined : 'arrow-forward'}
                onPress={next} wrapLabel />
            </View>
          </View>
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}
const styles = StyleSheet.create({
  flex: {flex: 1},
  column: {flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center'},
  row: {flexDirection: 'row', alignItems: 'center'},
  zone: {flex: 1, alignSelf: 'stretch'},
});
