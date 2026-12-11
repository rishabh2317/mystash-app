import React from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { TactileFilterChip } from '@/components/ui/TactileFilterChip';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_ACTION_INK } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { FEED_MIN_HIT_TARGET } from '@/src/ui/feedA11y';
import type { FindViewFilter } from '@/src/ui/find';

export type FindFilter = { id: FindViewFilter; label: string; count: number | null };

const icons = {
  all: 'layers-outline',
  processing: 'hourglass-outline',
  completed: 'checkmark-circle-outline',
  attention: 'alert-circle-outline',
} satisfies Record<FindViewFilter, React.ComponentProps<typeof Ionicons>['name']>;

export function FindFilterBar({ filters, selected, onSelect, sourcesOpen, sourceActive, onToggleSources }: {
  sourcesOpen: boolean;
  sourceActive: boolean;
  onToggleSources(): void;
  filters: FindFilter[];
  selected: FindViewFilter;
  onSelect(value: FindViewFilter): void;
}) {
  const { tokens } = useThemeMode();
  const { width, fontScale } = useWindowDimensions();
  const compact = (width - 2 * tokens.space.md - 44) / fontScale < 296;
  const ink = FIND_ACTION_INK[tokens.mode];
  const badgeColor = tokens.mode === 'titanium' ? '#EEE5F5' : '#382A43';

  return <View accessibilityLabel="Filter Finds" style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
    <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.xs }}>
      {filters.map(filter => {
        const active = selected === filter.id;
        return <View key={filter.id} style={{ flexBasis: compact ? '45%' : 0, flexGrow: 1, minWidth: 0, paddingTop: 9 }}>
          <TactileFilterChip shape="rectangle" selected={active}
            onPress={() => onSelect(filter.id)}
            accessibilityLabel={`${filter.label}, ${filter.count === null ? 'loading' : `${filter.count} finds`}`}
            contentStyle={{ minHeight: 60, paddingHorizontal: 4, paddingVertical: tokens.space.xs,
              alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <Ionicons accessible={false} name={icons[filter.id]} size={17} color={active ? tokens.color.text : tokens.color.textMuted}/>
            <Text style={[typeStyle(tokens, 'caption'), { fontSize: 12, lineHeight: 16, textAlign: 'center',
              color: tokens.color.text, fontFamily: tokens.fontFamily.medium }]}>{filter.label}</Text>
          </TactileFilterChip>
          {filter.count !== null && <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            pointerEvents="none" style={{ position: 'absolute', right: 4, top: 0, minWidth: 21, minHeight: 19,
              paddingHorizontal: 5, borderRadius: tokens.radius.pill, alignItems: 'center', justifyContent: 'center',
              borderWidth: 1, borderColor: tokens.color.canvasSoft, backgroundColor: badgeColor }}>
            <Text style={[typeStyle(tokens, 'tileMeta'), { fontVariant: ['tabular-nums'],
              fontFamily: tokens.fontFamily.semibold, color: ink }]}>{filter.count}</Text>
          </View>}
        </View>;
      })}
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={sourcesOpen ? 'Hide source filters' : 'Show source filters'}
      accessibilityState={{ expanded: sourcesOpen }} onPress={onToggleSources}
      style={{ width: FEED_MIN_HIT_TARGET, minHeight: 60, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons accessible={false} name={sourcesOpen ? 'chevron-up-outline' : 'chevron-down-outline'}
        size={18} color={sourceActive || sourcesOpen ? tokens.color.text : tokens.color.textMuted}/>
    </Pressable>
  </View>;
}
