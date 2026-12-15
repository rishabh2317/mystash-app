import { Image } from 'expo-image';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text as AppText } from '@/components/ui/Text';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { CREATE_COPY } from '@/src/ui/createCopy';

type Props = {
  visible: boolean;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
  title: string;
  productCountLabel: string;
  canViewCollection: boolean;
  onViewFeed: () => void;
  onViewCollection: () => void;
  onCreateAnother: () => void;
  /** Published Collection cover, shared by both publication entry points. */
  coverUrl?: string | null;
};

/** Full-screen publish success moment. Not an Alert. */
export function PublishSuccessScreen({
  visible,
  title,
  productCountLabel,
  canViewCollection,
  onViewFeed,
  onViewCollection,
  onCreateAnother,
  coverUrl,
}: Props) {
  const tokens = useThemeTokens();
  const chrome = outlineCardChrome(tokens);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onViewFeed}>
      <SafeAreaView
        style={[
          styles.screen,
          { backgroundColor: tokens.color.canvas, paddingHorizontal: tokens.space.md },
        ]}
      >
        <ScrollView contentContainerStyle={{ gap: tokens.space.md, paddingVertical: tokens.space.md }}>
          <AppText style={typeStyle(tokens, 'chromeTitle')}>Creator Studio</AppText>
          <View
            style={{
              padding: tokens.space.md,
              gap: tokens.space.sm,
              borderRadius: tokens.radius.lg,
              backgroundColor: tokens.color.success + '12',
              borderColor: tokens.color.success + '50',
              borderWidth: StyleSheet.hairlineWidth,
            }}
          >
            <Ionicons name="checkmark-circle-outline" size={28} color={tokens.color.success} />
            <AppText accessibilityRole="header" style={typeStyle(tokens, 'emptyTitle')}>
              Collection published
            </AppText>
            <AppText style={typeStyle(tokens, 'bodyMuted')}>{CREATE_COPY.publishSuccessBody}</AppText>
          </View>
          <Pressable
            disabled={!canViewCollection}
            accessibilityRole={canViewCollection ? 'button' : undefined}
            onPress={onViewCollection}
            style={[
              chrome,
              {
                flexDirection: 'row',
                alignItems: 'center',
                padding: tokens.space.sm,
                gap: tokens.space.md,
                borderRadius: tokens.radius.lg,
              },
            ]}
          >
            {coverUrl ? (
              <Image source={{ uri: coverUrl }} style={styles.editorCover} contentFit="cover" />
            ) : (
              <Ionicons name="videocam-outline" size={38} color={tokens.color.textMuted} />
            )}
            <View style={{ flex: 1, gap: tokens.space.xs }}>
              <AppText style={typeStyle(tokens, 'caption')}>Collection preview</AppText>
              <AppText style={typeStyle(tokens, 'sectionTitle')}>{title}</AppText>
              <AppText style={typeStyle(tokens, 'tileMeta')}>{productCountLabel}</AppText>
            </View>
            {canViewCollection && <Ionicons name="chevron-forward" size={18} color={tokens.color.textMuted} />}
          </Pressable>
        </ScrollView>
        <View style={{ gap: tokens.space.xs, paddingVertical: tokens.space.xs }}>
          {canViewCollection ? (
            <ActionButton
              label={CREATE_COPY.publishSuccessViewCollection}
              variant="filled"
              onPress={onViewCollection}
            />
          ) : null}
          <ActionButton
            label={CREATE_COPY.publishSuccessViewFeed}
            variant="quiet"
            onPress={onViewFeed}
          />
          <ActionButton
            label={CREATE_COPY.publishSuccessCreateAnother}
            variant="quiet"
            onPress={onCreateAnother}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  editorCover: {
    width: 72,
    height: 88,
  },
});
