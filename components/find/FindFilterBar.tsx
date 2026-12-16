import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { TactileFilterChip } from '@/components/ui/TactileFilterChip';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_ACTION_INK } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { FEED_MIN_HIT_TARGET } from '@/src/ui/feedA11y';
export type HistoryFilter<Id extends string> = {
  id: Id;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  count?: number | null;
};

export function FindFilterBar<Id extends string>({ filters, selected, onSelect, accessibilityLabel,
  sourcesOpen, sourceActive, onToggleSources }: {
  accessibilityLabel: string;
  sourcesOpen?: boolean;
  sourceActive?: boolean;
  onToggleSources?(): void;
  filters: readonly HistoryFilter<Id>[];
  selected: Id;
  onSelect(value: Id): void;
}) {
  const { tokens } = useThemeMode();
  const ink = FIND_ACTION_INK[tokens.mode];
  const badgeColor = tokens.mode === 'titanium' ? '#EEE5F5' : '#382A43';

  return <View accessibilityLabel={accessibilityLabel} style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, gap: tokens.space.xxs, paddingBottom: 2 }}>
      {filters.map(filter => {
        const active = selected === filter.id;
        return <View key={filter.id} style={{ flexGrow: 1, minWidth: 48, paddingTop: filter.count === undefined ? 0 : 9 }}>
          <TactileFilterChip shape="rectangle" selected={active}
            onPress={() => onSelect(filter.id)}
            accessibilityLabel={filter.count === undefined ? filter.label : `${filter.label}, ${filter.count === null ? 'loading' : `${filter.count} finds`}`}
            contentStyle={{ minHeight: 48, paddingHorizontal: 4, paddingVertical: tokens.space.xs,
              alignItems: 'center', justifyContent: 'center', gap: 1 }}>
            <Ionicons accessible={false} name={filter.icon} size={15} color={active ? tokens.color.text : tokens.color.textMuted}/>
            <Text style={[typeStyle(tokens, 'caption'), { fontSize: 12, lineHeight: 16, textAlign: 'center',
              color: tokens.color.text, fontFamily: tokens.fontFamily.medium }]}>{filter.label}</Text>
          </TactileFilterChip>
          {filter.count != null && <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            pointerEvents="none" style={{ position: 'absolute', right: 4, top: 0, minWidth: 21, minHeight: 19,
              paddingHorizontal: 5, borderRadius: tokens.radius.pill, alignItems: 'center', justifyContent: 'center',
              borderWidth: 1, borderColor: tokens.color.canvasSoft, backgroundColor: badgeColor }}>
            <Text style={[typeStyle(tokens, 'tileMeta'), { fontVariant: ['tabular-nums'],
              fontFamily: tokens.fontFamily.semibold, color: ink }]}>{filter.count}</Text>
          </View>}
        </View>;
      })}
    </ScrollView>
    {onToggleSources && <Pressable accessibilityRole="button" accessibilityLabel={sourcesOpen ? 'Hide source filters' : 'Show source filters'}
      accessibilityState={{ expanded: sourcesOpen }} onPress={onToggleSources}
      style={{ width: FEED_MIN_HIT_TARGET, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons accessible={false} name={sourcesOpen ? 'chevron-up-outline' : 'chevron-down-outline'}
        size={18} color={sourceActive || sourcesOpen ? tokens.color.text : tokens.color.textMuted}/>
    </Pressable>}
  </View>;
}
