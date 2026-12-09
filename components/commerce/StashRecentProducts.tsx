import React, { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { StashFilterBar } from './StashFilterBar';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { bagCategoryKey, type StashCategoryCardModel } from '@/src/ui/bag';
import { activeStashFilter, filterRecentStash, stashFilterOptions, STASH_FILTER_COPY } from '@/src/ui/stashFilters';

type Props<T> = {
  items: T[];
  categories: StashCategoryCardModel[];
  renderGrid: (items: T[], header: ReactNode) => ReactNode;
  banner?: ReactNode;
};

/** Account-keyed by Stash; existing Product cards/grid and collage navigation remain unchanged. */
export function StashRecentProducts<T extends { addedAt?: string; category?: string | null }>({ items, categories, renderGrid, banner }: Props<T>) {
  const tokens = useThemeTokens();
  const [selected, setSelected] = useState<string | null>(null);
  const options = useMemo(() => stashFilterOptions(categories), [categories]);
  const active = activeStashFilter(options, selected);
  const filtered = useMemo(() => filterRecentStash(items, active, item => bagCategoryKey(item.category)), [active, items]);
  const header = <View style={{ gap: tokens.space.xs }}>
    {banner}
    <Text style={typeStyle(tokens, 'sectionTitle')}>{STASH_FILTER_COPY.recentlyStashed}</Text>
    <StashFilterBar options={options} selected={active} onSelect={setSelected} accessibilityLabel={STASH_FILTER_COPY.products} />
  </View>;
  return <>{renderGrid(filtered, header)}</>;
}
