import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { METRICS, FIND_ACTION_TINT } from '@/src/theme/tokens';

type Props = { items: string[]; onSelect: (text: string) => void; onRemove: (text: string) => void };

export function RecentSearches({ items, onSelect, onRemove }: Props) {
  const { tokens: t } = useThemeMode();
  const { space, color, radius } = t;
  return (
    <View style={{ gap: space.xxs, paddingTop: space.sm }}>
      <View style={{paddingHorizontal: space.screenGutter}}>
        <SectionHeader title="Recent searches" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always"
        contentContainerStyle={{ paddingHorizontal: space.screenGutter, gap: space.xs }}>
        {items.map(query => (
          <View key={query} style={styles.pill}>
            {/* Inset just the surface so each action keeps a full touch target. */}
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, {
              top: space.xxs, bottom: space.xxs, borderRadius: radius.pill, backgroundColor: FIND_ACTION_TINT[t.mode],
            }]}/>
            <Pressable accessibilityRole="button" accessibilityLabel={'Search for '+query} onPress={() => onSelect(query)}
              style={({pressed}) => [styles.label, {paddingLeft: space.md, opacity: pressed ? t.motion.pressOpacity : 1}]}>
              <Text numberOfLines={1} style={[typeStyle(t,'caption'), {fontFamily:t.fontFamily.medium, color:color.text}]}>
                {query}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={'Remove '+query+' from recent searches'}
              onPress={() => onRemove(query)} style={({pressed}) => [styles.remove, {opacity:pressed ? t.motion.pressOpacity : 1}]}>
              <Ionicons name="close" size={ICON.compact} color={color.textMuted}/>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', minHeight: 44 },
  label: { minWidth: 44, maxWidth: 200, justifyContent: 'center', paddingVertical: METRICS.space.controlInset },
  remove: { width: 44, alignItems: 'center', justifyContent: 'center' },
});
