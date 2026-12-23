import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { STASH_SEGMENT, STASH_SEGMENT_TABS, type StashSegment } from '@/src/ui/stashPlaces';

type Props = {
  active: StashSegment;
  pending?: StashSegment;
  onChange: (tab: StashSegment) => void;
  children?: React.ReactNode;
};

export function StashTabs({ active, pending, onChange, children }: Props) {
  const { tokens } = useThemeMode();
  const {stack} = responsiveLayout(useWindowDimensions());
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: tokens.color.divider,
      }}
    >
      <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row' }}>
        {STASH_SEGMENT_TABS.map((tab) => {
          const selected = active === tab.id;
          const ink = selected || pending === tab.id ? tokens.color.primary : tokens.color.textMuted;
          const icon = tab.id === STASH_SEGMENT.products
            ? selected ? 'bag-handle' : 'bag-handle-outline'
            : selected ? 'location' : 'location-outline';
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected, busy: pending === tab.id }}
              onPress={() => onChange(tab.id)}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 48,
                justifyContent: 'center',
                alignItems: 'center',
                flexDirection: stack ? 'column' : 'row',
                paddingVertical: stack ? tokens.space.xs : 0,
                gap: tokens.space.xxs,
                paddingHorizontal: stack ? tokens.space.xxs : tokens.space.xs,
                opacity: pressed ? tokens.motion.pressOpacity : 1,
              })}
            >
              <Ionicons accessible={false} name={icon} size={ICON.inline} color={ink} />
              <Text
                numberOfLines={stack ? 2 : 1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                style={[
                  typeStyle(tokens, 'cardTitleLarge'),
                  {
                    color: ink, textAlign: 'center',
                    flexShrink: 1,
                    fontFamily: selected ? tokens.fontFamily.bold : tokens.fontFamily.medium,
                  },
                ]}
              >
                {tab.label}
              </Text>
              {selected && (
                <View
                  style={{
                    position: 'absolute',
                    bottom: -1,
                    height: 3,
                    left: '14%',
                    right: '14%',
                    borderRadius: tokens.radius.pill,
                    backgroundColor: ink,
                  }}
                />
              )}
            </Pressable>
          );
        })}
      </View>
      {children && (
        <>
          <View
            style={{
              width: 1,
              height: 20,
              backgroundColor: tokens.color.divider,
              marginEnd: tokens.space.xxs,
            }}
          />
          {children}
        </>
      )}
    </View>
  );
}
