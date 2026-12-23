import { BUTTON, ICON } from '@/src/theme/controls';
import React from 'react';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeMode } from '@/contexts/ThemeContext';

export function DiscoverCreatorsToggle({ expanded, onPress }: { expanded: boolean; onPress: () => void }) {
  const { tokens } = useThemeMode();
  const hit = hitSlopToMinTarget(BUTTON.compact);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={expanded ? 'Hide creator suggestions' : 'Show creator suggestions'}
      accessibilityState={{ expanded }}
      onPress={onPress}
      hitSlop={{ top: hit, bottom: hit, left: 6, right: 6 }}
      style={({ pressed }) => [styles.discoverToggle, {
        borderRadius: tokens.radius.md,
        borderColor: tokens.color.border,
        backgroundColor: tokens.color.surfaceSubtle,
        opacity: pressed ? tokens.motion.pressOpacity : 1,
      }]}
    >
      <Ionicons name={expanded ? 'person-add' : 'person-add-outline'} size={ICON.inline} color={tokens.color.text} />
    </Pressable>
  );
}
const styles = StyleSheet.create({
  discoverToggle: {
    width: BUTTON.compact,
    height: BUTTON.compact,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
