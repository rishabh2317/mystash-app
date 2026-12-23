import { CHROME } from '@/src/theme/palettes';
import { METRICS, IMMERSIVE_TOKENS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React, { useMemo } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FIND_ACTION_INK } from '@/src/theme/tokens';
import { HapticTab, TabArtwork, TabPill } from '@/components/haptic-tab';
import { useFindTabAction } from '@/components/find/FindTabActions';
import { FindOrb } from '@/components/chrome/FindOrb';
import { useAuth } from '@/contexts/AuthContext';
import { useCartOptional } from '@/contexts/CartContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import {
  APP_TAB_ICON_SIZE,
  APP_TAB_ITEMS,
  bagBadgeCount,
  formatBagBadgeText,
} from '@/src/ui/chrome';

/** Solid black Watch footer — always, regardless of theme mode. */
const WATCH_TAB_BAR_BG = IMMERSIVE_TOKENS.stage;
/** Content row above safe-area — slightly taller for premium spacing. */
const TAB_BAR_CONTENT_HEIGHT = 56;
const FIND_TAB_CONTENT_HEIGHT = 84;


function StashTabIcon({ color, focused }: { color: string; focused: boolean }) {
  const { tokens } = useThemeMode();
  const { user } = useAuth();
  const cart = useCartOptional();
  const count = bagBadgeCount(Boolean(user), cart?.itemCount ?? 0);

  return (
    <View style={styles.stashIconWrap}>
      <Ionicons name={focused ? APP_TAB_ITEMS[3].activeIcon : APP_TAB_ITEMS[3].icon} size={APP_TAB_ICON_SIZE} color={color} />
      {count > 0 ? (
        <View
          style={[
            styles.stashBadge,
            {
              backgroundColor: tokens.color.dangerFill,
              borderRadius: tokens.radius.pill,
            },
          ]}
        >
          <Text style={[typeStyle(tokens, 'badge'), { color: tokens.color.dangerOn }]}>
            {formatBagBadgeText(count)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Canonical tab bar: Watch · Explore · Find · Stash · Profile.
 * Watch (feed) keeps a solid black footer; every other screen matches TopBar
 * chrome (`canvasSoft`) so scaffold + header + footer read as one surface.
 */
export function AppTabBar({ hideWatchBar = false }: { hideWatchBar?: boolean }) {
  const findTabAction = useFindTabAction();
  const insets = useSafeAreaInsets();
  const { tokens } = useThemeMode();
  const bottomInset = Math.max(insets.bottom, tokens.space.xs);
  /** Same chrome token as page TopBar — not a separate white/grey strip. */
  const pageChrome = tokens.color.canvasSoft;

  const screenOptions = useMemo(
    () => ({
      tabBarActiveTintColor: tokens.color.text,
      tabBarInactiveTintColor: tokens.color.tabInactive,
      tabBarLabelStyle: {
        fontSize: tokens.fontSize.micro,
        lineHeight: tokens.lineHeight.micro,
        fontFamily: tokens.fontFamily.medium,
        fontWeight: tokens.fontWeight.regular,
        marginTop: METRICS.space.hair,
      },
      tabBarIconStyle: {
        marginTop: METRICS.space.hair,
      },
      tabBarStyle: {
        backgroundColor: pageChrome,
        borderTopWidth: 0,
        borderTopColor: 'transparent',
        elevation: 0,
        shadowOpacity: 0,
        shadowColor: 'transparent',
        height: TAB_BAR_CONTENT_HEIGHT + bottomInset,
        paddingTop: tokens.space.xs,
        paddingBottom: bottomInset,
        ...Platform.select({
          ios: { shadowOffset: { width: 0, height: 0 } },
          default: {},
        }),
      },
      headerShown: false,
      tabBarHideOnKeyboard: true,
      tabBarItemStyle: { justifyContent: 'flex-end' as const },
      tabBarButton: (props: React.ComponentProps<typeof HapticTab>) => (
        <HapticTab {...props} style={[props.style, { maxHeight: TAB_BAR_CONTENT_HEIGHT - tokens.space.xs }]} />
      ),
    }),
    [
      bottomInset,
      pageChrome,
      tokens.color.tabInactive,
      tokens.color.text,
      tokens.fontFamily.medium,
      tokens.fontSize.micro,
      tokens.fontWeight.regular,
      tokens.lineHeight.micro,
      tokens.space.xs,
    ],
  );

  function renderTabIcon(index: 0 | 1 | 3 | 4, focused: boolean, tint: string) {
    const footerMode = index === 0 ? 'nebula' : tokens.mode;
    const color = focused ? FIND_ACTION_INK[footerMode] : tint;
    return (
      <View style={styles.iconCapsule}>
        <TabPill focused={focused} tint={CHROME[footerMode].activeTab}/>
        {index === 3 ? (
          <StashTabIcon color={color} focused={focused} />
        ) : (
          <Ionicons name={focused ? APP_TAB_ITEMS[index].activeIcon : APP_TAB_ITEMS[index].icon} size={APP_TAB_ICON_SIZE} color={color} />
        )}
      </View>
    );
  }

  return (
    <Tabs initialRouteName="find" screenOptions={screenOptions}>
      <Tabs.Screen
        name={APP_TAB_ITEMS[0].name}
        options={{
          title: APP_TAB_ITEMS[0].title,
          tabBarStyle: [screenOptions.tabBarStyle, { position: 'absolute', backgroundColor: WATCH_TAB_BAR_BG }, hideWatchBar && { display: 'none' }],
          tabBarActiveTintColor: tokens.immersive.text,
          tabBarInactiveTintColor: tokens.immersive.tabInactive,
          tabBarIcon: ({ color, focused }) => renderTabIcon(0, focused, color),
        }}
      />
      <Tabs.Screen
        name={APP_TAB_ITEMS[1].name}
        options={{
          title: APP_TAB_ITEMS[1].title,
          tabBarIcon: ({ color, focused }) => renderTabIcon(1, focused, color),
        }}
      />
      <Tabs.Screen
        name={APP_TAB_ITEMS[2].name}
        listeners={({ navigation }) => ({
          tabPress: event => {
            if (navigation.isFocused() && findTabAction.current) {
              event.preventDefault();
              findTabAction.current();
            }
          },
        })}
        options={{
          title: APP_TAB_ITEMS[2].title,
          // Reserve the raised sphere's full touch area inside the native tab bar.
          tabBarStyle: [screenOptions.tabBarStyle, { height: FIND_TAB_CONTENT_HEIGHT + bottomInset, paddingTop: 0 }],
          tabBarButton: props => props['aria-selected'] ? (
            <HapticTab {...props} haptics={false} style={[props.style, styles.findTabButton]}>
              <TabArtwork raised><FindOrb /></TabArtwork>
            </HapticTab>
          ) : <HapticTab {...props} haptics={false} />,
          tabBarIcon: () => (
            <TabArtwork>
              <Image accessible={false} source={require('../../public/home/media/favicon-orb.png')}
                resizeMode="contain" style={{ width: 32, height: 32 }} />
            </TabArtwork>
          ),
        }}
      />
      <Tabs.Screen
        name={APP_TAB_ITEMS[3].name}
        options={{
          title: APP_TAB_ITEMS[3].title,
          tabBarIcon: ({ color, focused }) => renderTabIcon(3, focused, color),
        }}
      />
      <Tabs.Screen
        name={APP_TAB_ITEMS[4].name}
        options={{
          title: APP_TAB_ITEMS[4].title,
          tabBarIcon: ({ color, focused }) => renderTabIcon(4, focused, color),
        }}
      />
      <Tabs.Screen name="index" options={{ href: null, tabBarStyle: {display: 'none'} }} />
      <Tabs.Screen name="create" options={{ href: null, headerShown: false }} />
      {/* Nested detail stack — keeps bottom nav; not a tab destination. */}
      <Tabs.Screen name="collection" options={{ href: null, headerShown: false }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconCapsule: {
    width: 42,
    height: 28,
    borderRadius: METRICS.radius.tabIndicator,
    alignItems: 'center',
    justifyContent: 'center',
  },
  findTabButton: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  stashIconWrap: {
    width: APP_TAB_ICON_SIZE + 8,
    height: APP_TAB_ICON_SIZE + 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stashBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 18,
    minHeight: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: METRICS.space.badgeInset,
  },
});
