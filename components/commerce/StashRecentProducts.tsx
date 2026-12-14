import React, { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { StashFilterBar } from './StashFilterBar';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { bagCategoryKey, type StashCategoryCardModel } from '@/src/ui/bag';
import { activeStashFilter, filterRecentStash, stashFilterOptions, STASH_FILTER_COPY } from '@/src/ui/stashFilters';

type Props<T> = {
  searching?: boolean;
  items: T[];
  categories: Pick<StashCategoryCardModel,'key'|'title'>[];
  selected?:string|null;
  onSelect?:(key:string|null)=>void;
  renderGrid: (items: T[], header: ReactNode) => ReactNode;
  banner?: ReactNode;
  findMore?: ReactNode;
};

/** Account-keyed by Stash; existing Product cards/grid and collage navigation remain unchanged. */
export function StashRecentProducts<T extends { addedAt?: string; category?: string | null }>({ searching, items, categories, renderGrid, banner,findMore,selected:external,onSelect }: Props<T>) {
  const tokens = useThemeTokens();
  const [selected, setSelected] = useState<string | null>(null);
  const options = useMemo(() => stashFilterOptions(categories), [categories]);
  const active = activeStashFilter(options, onSelect?external??null:selected);
  const filtered = useMemo(() => onSelect?items:filterRecentStash(items, active, item => bagCategoryKey(item.category)), [active, items,onSelect]);
  const header = <View style={{ gap: tokens.space.xs }}>
    {banner}
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:tokens.space.xs}}>
      <Text style={[typeStyle(tokens, 'sectionTitle'),{flexShrink:1}]}>{searching?'Search results':STASH_FILTER_COPY.recentlyStashed}</Text>
      {findMore}
    </View>
    {!onSelect && <StashFilterBar options={options} selected={active} onSelect={onSelect??setSelected} accessibilityLabel={STASH_FILTER_COPY.products} />}
  </View>;
  return <>{renderGrid(filtered, header)}</>;
}
