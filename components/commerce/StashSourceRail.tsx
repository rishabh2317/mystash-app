import { FailureState } from '@/components/status/FailureState';
import React, { useCallback, useRef, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, FlatList, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { findApi } from '@/src/services/findApi';
import { createStashSourcesController } from '@/src/state/stashSourcesController';
import { typeStyle } from '@/src/theme/typography';
import { StashSourceCard } from './StashSourceCard';

/** One mixed rail lives above the tabs; selecting a tab never remounts this reader. */
export function StashSourceRail({ owner, revision, onOpen }: { owner: string; revision: string; onOpen(id: string): void }) {
  const { tokens } = useThemeMode(), { width } = useWindowDimensions();
  const ref = useRef<ReturnType<typeof createStashSourcesController> | null>(null);
  if (!ref.current) ref.current = createStashSourcesController((kind, cursor, account) =>
    findApi.sourceSummaries(kind, { cursor: cursor ?? undefined }, account));
  const controller = ref.current;
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  useFocusEffect(useCallback(() => {
    void revision; controller.configure(owner); controller.setActive(true); void controller.refresh();
    return () => controller.setActive(false);
  }, [controller, owner, revision]));
  const visible = state.owner === owner ? state.items : [];
  const cardWidth = Math.floor((width - 2 * tokens.space.md - 3 * tokens.space.xs) / 3.4);
  return <View style={{ gap: tokens.space.xs }}>
    <Text accessibilityRole="header" style={typeStyle(tokens, 'sectionTitle')}>Saved from your Finds</Text>
    {!state.loaded && !visible.length ? <ActivityIndicator color={tokens.color.primary} /> : visible.length ?
      <FlatList horizontal showsHorizontalScrollIndicator={false} data={visible}
        initialNumToRender={4} maxToRenderPerBatch={5} windowSize={5}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        keyExtractor={source => source.id}
        renderItem={({item}) => <StashSourceCard source={item} width={cardWidth} onPress={() => onOpen(item.id)} />}
        getItemLayout={(_, index) => ({ index, length: cardWidth, offset: index * (cardWidth + tokens.space.xs) })}
        contentContainerStyle={{ gap: tokens.space.xs, paddingVertical: tokens.space.xxs, paddingRight: tokens.space.sm }}
        ListFooterComponent={state.hasMore ? <Pressable accessibilityRole="button" disabled={state.more} onPress={() => void controller.loadMore()}
          style={{ minWidth: 80, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={typeStyle(tokens, 'link')}>{state.more ? 'Loading…' : 'See more'}</Text>
        </Pressable> : null}
      /> : !state.error ? <Text style={typeStyle(tokens, 'caption')}>Captures with saved items will appear here.</Text> : null}
    {state.error ? <FailureState error={state.error} variant="inline" onRetry={()=>void controller.refresh()} /> : null}
  </View>;
}
