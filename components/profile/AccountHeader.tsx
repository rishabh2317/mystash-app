import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Image, LinearGradient as Fade, Mask, Rect, Stop } from 'react-native-svg';

import { HeaderGlow } from '@/components/chrome/HeaderGlow';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_HEADER as ink, PRIMARY_ACTION_COLORS, raisedCardChrome, STASH_HEADER } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

const glass = require('@/assets/images/mystash-profile-glass.png');
const CONTROL = 36;
export const ACCOUNT_PORTRAIT = 68;
const ACTION_HEIGHT = 44;

// The pinned toolbar and scrolling identity show adjacent slices of the same artwork.
function AccountBackdrop({ lower = false }: { lower?: boolean }) {
  const { tokens } = useThemeMode();
  const { top } = useSafeAreaInsets();
  const toolbar = top + tokens.space.xs + CONTROL + tokens.space.md;
  const artworkHeight = toolbar + ACCOUNT_PORTRAIT + ACTION_HEIGHT + 2 * tokens.space.md;
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, {
      top: lower ? -toolbar : 0,
    }]}>
      <LinearGradient colors={STASH_HEADER[tokens.mode].gradient} start={{x:0,y:0}} end={{x:1,y:0}}
        style={StyleSheet.absoluteFill} />
      <View style={{height: artworkHeight}}>
        <HeaderGlow />
        <Svg width="100%" height="100%" viewBox="0 0 1536 1024" preserveAspectRatio="none">
          <Defs>
            <Fade id="accountFade" x1="0%" x2="100%" y1="0%" y2="0%">
              <Stop offset="0.49" stopColor={tokens.color.onPrimary} stopOpacity={0} />
              <Stop offset="0.74" stopColor={tokens.color.onPrimary} stopOpacity={0.48} />
              <Stop offset="1" stopColor={tokens.color.onPrimary} stopOpacity={0.85} />
            </Fade>
            <Mask id="accountGlass" maskUnits="userSpaceOnUse" x={0} y={0} width={1536} height={1024}>
              <Rect width={1536} height={1024} fill="url(#accountFade)" />
            </Mask>
          </Defs>
          <Image href={glass} width={1536} height={1024} mask="url(#accountGlass)" />
        </Svg>
      </View>
    </View>
  );
}

export function AccountToolbar({ children }: React.PropsWithChildren) {
  const { tokens } = useThemeMode();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.row, { overflow: 'hidden', paddingTop: top + tokens.space.xs,
      paddingHorizontal: tokens.space.md, paddingBottom: tokens.space.md }]}>
      <AccountBackdrop />
      <Text accessibilityRole="header" numberOfLines={1}
        style={[styles.flex, typeStyle(tokens, 'chromeTitle'), { color: ink.text }]}>My Account</Text>
      {children}
    </View>
  );
}

export function AccountPanel({ children }: React.PropsWithChildren) {
  const { tokens } = useThemeMode();
  return (
    <View style={{ overflow: 'hidden', marginHorizontal: -tokens.space.md, paddingHorizontal: tokens.space.md,
      paddingBottom: tokens.space.md, borderBottomLeftRadius: tokens.radius.xxl, borderBottomRightRadius: tokens.radius.xxl }}>
      <AccountBackdrop lower />
      {children}
    </View>
  );
}

export function AccountActions({ edit, following, toggle, expanded }: {
  edit: () => void; following: () => void; toggle: () => void; expanded: boolean;
}) {
  const { tokens } = useThemeMode();
  const primary = PRIMARY_ACTION_COLORS.titanium;
  const label = [typeStyle(tokens, 'tileTitle'), { fontFamily: tokens.fontFamily.bold }];
  return (
    <View style={[styles.row, { gap: tokens.space.xs }]}>
      <Pressable onPress={edit} accessibilityLabel={PERSONAL_PROFILE_COPY.editProfile} accessibilityRole="button" style={({pressed}) => [
        styles.action, styles.flex, { borderRadius: tokens.radius.md, backgroundColor: primary.tint,
          gap: tokens.space.xxs, opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
        <Ionicons name="pencil-outline" size={16} color={primary.ink} />
        <Text numberOfLines={1} adjustsFontSizeToFit style={[label, {color:primary.ink, flexShrink:1}]}>{PERSONAL_PROFILE_COPY.editProfile}</Text>
      </Pressable>
      <Pressable onPress={following} accessibilityLabel={PERSONAL_PROFILE_COPY.followingLabel} accessibilityRole="button" style={({pressed}) => [
        styles.action, styles.flex, accountGlassControl, { borderRadius: tokens.radius.md,
          gap: tokens.space.xxs, opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
        <Ionicons name="people-outline" size={16} color={ink.text} />
        <Text numberOfLines={1} adjustsFontSizeToFit style={[label, {color:ink.text, flexShrink:1}]}>{PERSONAL_PROFILE_COPY.followingLabel}</Text>
      </Pressable>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{expanded}}
        accessibilityLabel={expanded ? 'Hide creator suggestions' : 'Show creator suggestions'}
        style={({pressed}) => [styles.action, accountGlassControl, { width: 46, borderRadius: tokens.radius.md,
          opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
        <Ionicons name={expanded ? 'person-add' : 'person-add-outline'} size={19} color={ink.text} />
      </Pressable>
    </View>
  );
}

export function CreatorSetupRow({ title, body, onPress }: {
  title: string; body: string; onPress: () => void;
}) {
  const { tokens } = useThemeMode();
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [
      styles.row, raisedCardChrome(tokens), {
        marginVertical: tokens.space.xxs,
        padding: tokens.space.xs, gap: tokens.space.sm, minHeight: 68,
        opacity: pressed ? tokens.motion.pressOpacity : 1,
      },
    ]}>
      <View style={[styles.badge, { backgroundColor: accent.tint, borderRadius: tokens.radius.md }]}>
        <Ionicons name="sparkles-outline" size={20} color={accent.ink} />
      </View>
      <View style={styles.flex}>
        <Text style={[typeStyle(tokens, 'cardTitleLarge'), {fontFamily: tokens.fontFamily.bold}]}>{title}</Text>
        <Text style={typeStyle(tokens, 'caption')}>{body}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={accent.ink} />
    </Pressable>
  );
}

export const accountGlassControl = {
  backgroundColor: ink.glass, borderColor: ink.outline, borderWidth: 1,
  width: CONTROL, height: CONTROL, alignItems: 'center', justifyContent: 'center',
} as const;

const styles = StyleSheet.create({
  badge: { width: CONTROL, height: CONTROL, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  action: { minHeight: ACTION_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
