import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_HEADER as ink, PRIMARY_ACTION_COLORS, insetRadius, raisedCardChrome, ACCOUNT_ART } from '@/src/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import { typeStyle } from '@/src/theme/typography';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

export const ACCOUNT_CONTROL_SIZE = 36;
export const ACCOUNT_PORTRAIT = 68;
const ACTION_HEIGHT = MIN_TOUCH_TARGET;

// One static path keeps the contour spacing independent of screen density.
// The centre drifts as the curves widen, like ridges wrapping around a thumb.
const ridges = Array.from({ length: 26 }, (_, i) => {
  const x = 352 - i * 1.6;
  const y = 133 + i * 0.9;
  const r = 10 + i * 5.6;
  const tail = Math.max(0, 420 - x - r * 1.32);
  return `M420 ${y + r * 0.86 + 28}
    C400 ${y + r * 0.86 + 24} ${x + r * 1.12} ${y + r * 0.94} ${x + r * 0.9} ${y + r * 0.86}
    C${x - r * 0.2} ${y + r * 0.47} ${x - r * 1.45} ${y + r * 0.83} ${x - r} ${y - r * 0.13}
    C${x - r * 0.52} ${y - r * 1.17} ${x + r * 0.69} ${y - r * 1.18} ${x + r * 0.72} ${y - r * 0.43}
    C${x + r * 0.75} ${y + r * 0.02} ${x + r * 0.5} ${y + r * 0.18} ${x + r * 1.32} ${y + r * 0.42}
    l${tail} ${tail * 0.29}`;
}).join(' ');

// The pinned toolbar and scrolling identity show adjacent slices of one illustration.
function AccountBackdrop({ lower = false }: { lower?: boolean }) {
  const { tokens } = useThemeMode();
  const { top } = useSafeAreaInsets();
  const palette = ACCOUNT_ART[tokens.mode];
  const toolbar = top + tokens.space.xs + ACCOUNT_CONTROL_SIZE + tokens.space.md;
  const artworkHeight = toolbar + ACCOUNT_PORTRAIT + ACTION_HEIGHT + 2 * tokens.space.md;
  const id = React.useId().replace(/[^a-z0-9]/gi, '');
  const lights = [
    { name: 'violet', x: '74%', y: '50%', rx: '49%', ry: '69%', color: palette.bloom },
    { name: 'blue', x: '101%', y: '66%', rx: '35%', ry: '50%', color: palette.horizon },
  ];
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { top: lower ? -toolbar : 0 }]}>
      <LinearGradient colors={palette.base} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFill} />
      <Svg width="100%" height={artworkHeight} viewBox="0 0 400 240" preserveAspectRatio="none">
        <Defs>
          {lights.map(({name, x, y, rx, ry, color}) => (
            <RadialGradient key={name} id={id + name} cx={x} cy={y} rx={rx} ry={ry}>
              <Stop offset="0" stopColor={color} stopOpacity={0.54} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          ))}
          <RadialGradient id={id + 'ink'} cx="50%" cy="48%" rx="34%" ry="20%">
            <Stop offset="0" stopColor={palette.sheen} stopOpacity={0.51} />
            <Stop offset="0.55" stopColor={palette.thread} stopOpacity={0.3} />
            <Stop offset="1" stopColor={palette.thread} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        {lights.map(({name}) => <Rect key={name} width={400} height={240} fill={`url(#${id}${name})`} />)}
        <Path d={ridges} fill="none" stroke={`url(#${id}ink)`} strokeWidth={1.1} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

export function AccountToolbar({ children }: React.PropsWithChildren) {
  const { tokens } = useThemeMode();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.row, { overflow: 'hidden', paddingTop: top + tokens.space.xs,
      paddingHorizontal: tokens.space.screenGutter, paddingBottom: tokens.space.md }]}>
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
    <View style={{ overflow: 'hidden', marginHorizontal: -tokens.space.screenGutter, paddingHorizontal: tokens.space.screenGutter,
      paddingBottom: tokens.space.md, borderBottomLeftRadius: tokens.radius.header, borderBottomRightRadius: tokens.radius.header }}>
      <AccountBackdrop lower />
      {children}
    </View>
  );
}

export function AccountActions({ edit, following, toggle, expanded }: {
  edit: () => void; following: () => void; toggle: () => void; expanded: boolean;
}) {
  const { tokens } = useThemeMode();
  const {stack} = responsiveLayout(useWindowDimensions());
  const actionLayout = stack ? {flexDirection: 'column' as const, paddingVertical: tokens.space.xs} : undefined;
  const primary = PRIMARY_ACTION_COLORS.titanium;
  const label = [typeStyle(tokens, 'tileTitle'), { fontFamily: tokens.fontFamily.bold }];
  return (
    <View style={[styles.row, { gap: tokens.space.xs }]}>
      <Pressable onPress={edit} accessibilityLabel={PERSONAL_PROFILE_COPY.editProfile} accessibilityRole="button" style={({pressed}) => [
        styles.action, styles.flex, actionLayout, { borderRadius: tokens.radius.md, backgroundColor: primary.tint,
          gap: tokens.space.xxs, opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
        <Ionicons name="pencil-outline" size={ICON.compact} color={primary.ink} />
        <Text numberOfLines={stack ? 2 : 1} adjustsFontSizeToFit style={[label, {textAlign:"center", color:primary.ink, flexShrink:1}]}>{PERSONAL_PROFILE_COPY.editProfile}</Text>
      </Pressable>
      <Pressable onPress={following} accessibilityLabel={PERSONAL_PROFILE_COPY.followingLabel} accessibilityRole="button" style={({pressed}) => [
        styles.action, styles.flex, accountGlassControl, actionLayout, { borderRadius: tokens.radius.md,
          gap: tokens.space.xxs, opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
        <Ionicons name="people-outline" size={ICON.compact} color={ink.text} />
        <Text numberOfLines={stack ? 2 : 1} adjustsFontSizeToFit style={[label, {textAlign:"center", color:ink.text, flexShrink:1}]}>{PERSONAL_PROFILE_COPY.followingLabel}</Text>
      </Pressable>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{expanded}}
        accessibilityLabel={expanded ? 'Hide creator suggestions' : 'Show creator suggestions'}
        style={({pressed}) => [styles.action, accountGlassControl, { width: MIN_TOUCH_TARGET, borderRadius: tokens.radius.md,
          opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
        <Ionicons name={expanded ? 'person-add' : 'person-add-outline'} size={ICON.card} color={ink.text} />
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
      styles.row, raisedCardChrome(tokens, 'grouped'), {
        borderRadius: tokens.radius.feature, marginVertical: tokens.space.xxs,
        padding: tokens.space.cardPadding, gap: tokens.space.sm, minHeight: 68,
        opacity: pressed ? tokens.motion.pressOpacity : 1,
      },
    ]}>
      <View style={[styles.badge, { backgroundColor: accent.tint, borderRadius: insetRadius(tokens.radius.feature, tokens.space.cardPadding) }]}>
        <Ionicons name="sparkles-outline" size={ICON.card} color={accent.ink} />
      </View>
      <View style={styles.flex}>
        <Text style={[typeStyle(tokens, 'cardTitleLarge'), {fontFamily: tokens.fontFamily.bold}]}>{title}</Text>
        <Text style={typeStyle(tokens, 'caption')}>{body}</Text>
      </View>
      <Ionicons name="chevron-forward" size={ICON.chevron} color={accent.ink} />
    </Pressable>
  );
}

export const accountGlassControl = {
  backgroundColor: ink.glass, borderColor: ink.outline, borderWidth: 1,
  width: ACCOUNT_CONTROL_SIZE, height: ACCOUNT_CONTROL_SIZE, alignItems: 'center', justifyContent: 'center',
} as const;

const styles = StyleSheet.create({
  badge: { width: ACCOUNT_CONTROL_SIZE, height: ACCOUNT_CONTROL_SIZE, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, minWidth: 0 },
  action: { minHeight: ACTION_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
