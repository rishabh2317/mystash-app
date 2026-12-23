import { CreatorThumbnail } from '@/components/creator/CreatorPanel';
import { ICON } from '@/src/theme/controls';
import { EmptyState } from '@/components/status/EmptyState';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { PRIMARY_ACTION_COLORS, raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import {
  listCreatorLibrary,
  type CreatorLibraryItem,
  type CreatorLibrarySnapshot,
} from '@/src/services/creatorLibraryApi';
import { CREATE_COPY } from '@/src/ui/createCopy';
import { studioPlatformLabel } from '@/src/ui/createStudioFlow';

export type StudioLibrarySelection = {
  sourceUrl: string;
  title?: string;
  thumbnail?: string;
  platform?: string;
  contentSourceId?: string;
};

type Props = {
  appearance?: 'default' | 'studio';
  selectedUrl?: string | null;
  onSelect: (video: StudioLibrarySelection) => void;
};

/** Already-synced videos as a selection list — no enclosing card. */
export function CreateStudioLibraryPicker({ selectedUrl, onSelect, appearance = 'default' }: Props) {
  const { tokens } = useThemeMode();
  const [snapshot, setSnapshot] = useState<CreatorLibrarySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    listCreatorLibrary()
      .then((next) => {
        setSnapshot(next);
        setError(next.sync?.error ?? null);
      })
      .catch((e: unknown) => setError(apiFailureMessage(e)));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const items = snapshot?.items ?? [];

  return (
    <View style={{ gap: tokens.space.xs }}>
      {!snapshot && !error && <ActivityIndicator accessibilityLabel="Loading synced videos" color={tokens.color.primary} />}
      {error ? <FailureState error={error} variant="inline" onRetry={()=>void load()} /> : null}
      {items.length === 0 ? (
        snapshot && !error ? (
          <View style={appearance === 'studio' && [raisedCardChrome(tokens), { paddingVertical: tokens.space.sm }]}>
            <EmptyState compact title={CREATE_COPY.libraryEmpty} body={CREATE_COPY.libraryEmptyHint}
              artwork={<View style={{ padding: tokens.space.sm, borderRadius: tokens.radius.card,
                backgroundColor: PRIMARY_ACTION_COLORS[tokens.mode].tint }}>
                <Ionicons name="videocam-outline" size={ICON.navigation} color={tokens.color.primary} />
              </View>} />
          </View>
        ) : null
      ) : (
        items.slice(0, 12).map((item) => (
          <LibraryRow
            key={item.membershipId}
            item={item}
            selected={selectedUrl === item.canonicalUrl}
            onSelect={onSelect}
          />
        ))
      )}
    </View>
  );
}

function LibraryRow({
  item,
  selected,
  onSelect,
}: {
  item: CreatorLibraryItem;
  selected: boolean;
  onSelect: (video: StudioLibrarySelection) => void;
}) {
  const { tokens } = useThemeMode();
  const unavailable = item.availability === 'unavailable';
  const chrome = raisedCardChrome(tokens);

  return (
    <Pressable
      onPress={() => {
        if (unavailable || !item.canonicalUrl) return;
        onSelect({
          sourceUrl: item.canonicalUrl,
          title: item.title ?? undefined,
          thumbnail: item.thumbnailUrl ?? undefined,
          platform: item.platform,
          contentSourceId: item.contentSourceId,
        });
      }}
      disabled={unavailable}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: unavailable }}
      accessibilityLabel={item.title || item.externalId}
      style={({ pressed }) => [
        styles.row,
        {
          ...chrome,
          borderWidth: tokens.stroke.thin,
          borderColor: selected ? tokens.color.primary : 'transparent',
          backgroundColor: selected ? PRIMARY_ACTION_COLORS[tokens.mode].tint : chrome.backgroundColor,
          borderRadius: tokens.radius.md,
          paddingVertical: tokens.space.xs,
          paddingHorizontal: tokens.space.xs,
          gap: tokens.space.sm,
          opacity: controlOpacity(
            resolveControlPhase({ pressed, disabled: unavailable }),
            tokens.motion.pressOpacity,
          ),
        },
      ]}
    >
      <CreatorThumbnail uri={item.thumbnailUrl} />
      <View style={{ flex: 1, gap: tokens.space.xxs }}>
        <Text numberOfLines={1} style={typeStyle(tokens, 'tileTitle')}>
          {item.title || item.externalId}
        </Text>
        <Text style={typeStyle(tokens, 'tileMeta')}>{studioPlatformLabel(item.platform)}</Text>
        {item.canonicalUrl ? (
          <Text numberOfLines={1} style={typeStyle(tokens, 'tileMeta')}>
            {item.canonicalUrl}
          </Text>
        ) : null}
        {unavailable ? (
          <Text style={typeStyle(tokens, 'tileMeta')}>{CREATE_COPY.libraryUnavailable}</Text>
        ) : null}
      </View>
      {selected ? (
        <Text style={[typeStyle(tokens, 'tileTitle'), { maxWidth: '30%', color: tokens.color.primary }]}>{CREATE_COPY.videoSelectedBadge}</Text>
      ) : unavailable ? null : (
        <Ionicons name="chevron-forward-outline" size={ICON.chevron} color={tokens.color.textMuted} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});
