import { METRICS } from '@/src/theme/tokens';
import { ICON } from '@/src/theme/controls';
import { typeStyle } from '@/src/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useAuth } from '@/contexts/AuthContext';
import { useCartOptional } from '@/contexts/CartContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import {
  bagBadgeCount,
  bagButtonAccessibilityLabel,
  formatBagBadgeText,
  type TopBarMode,
} from '@/src/ui/chrome';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';

type Props = {
  mode?: TopBarMode;
};

/** Universal commerce entry. Navigates to the Stash tab (`/stash`; `/cart` redirects). */
export function BagButton({ mode = 'page' }: Props) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const { user } = useAuth();
  const cart = useCartOptional();
  const count = bagBadgeCount(Boolean(user), cart?.itemCount ?? 0);
  const immersive = mode === 'immersive';
  const iconColor = immersive ? tokens.immersive.icon : tokens.color.icon;

  return (
    <Pressable
      onPress={() => router.push('/stash')}
      accessibilityRole="button"
      accessibilityLabel={bagButtonAccessibilityLabel(count)}
      hitSlop={hitSlopToMinTarget(40)}
      style={({ pressed }) => [
        styles.btn,
        immersive
          ? {
              backgroundColor: tokens.immersive.controlStrong,
              borderRadius: tokens.radius.pill,
            }
          : null,
        {
          opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
        },
      ]}
    >
      <Ionicons name="bag-handle-outline" size={ICON.toolbar} color={iconColor} />
      {count > 0 ? (
        <View
          style={[
            styles.badge,
            { backgroundColor: tokens.color.dangerFill, borderRadius: tokens.radius.pill },
          ]}
        >
          <Text style={[typeStyle(tokens, 'badge'), { color: tokens.color.dangerOn }]}>
            {formatBagBadgeText(count)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    minHeight: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: METRICS.space.badgeInset,
  },
});
