import { METRICS } from '@/src/theme/tokens';
import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useThemeMode } from '@/contexts/ThemeContext';
import { BAG_COPY } from '@/src/ui/contracts';

type Props = {
  visible: boolean;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
  productTitle?: string | null;
  onYes: () => void;
  onNo: () => void;
};

/** Internal name stays Cart*; user-facing copy is Keep in Stash? */
export function CartPurchaseConfirmModal({
  visible,
  productTitle,
  onYes,
  onNo,
}: Props) {
  const { tokens } = useThemeMode();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onNo}>
      <View style={[styles.backdrop, { backgroundColor: tokens.overlay.scrim }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: tokens.color.canvasEnd,
              borderRadius: tokens.radius.xl,
            },
          ]}
        >
          <Text style={[styles.title, { color: tokens.color.text }]}>{BAG_COPY.keepInBag}</Text>
          {productTitle ? (
            <Text style={[styles.subtitle, { color: tokens.color.textMuted }]} numberOfLines={2}>
              {productTitle}
            </Text>
          ) : (
            <Text style={[styles.subtitle, { color: tokens.color.textMuted }]}>
              Did you buy this product?
            </Text>
          )}
          <View style={styles.row}>
            <Pressable
              onPress={onNo}
              style={[styles.btn, { borderColor: tokens.color.border, borderRadius: tokens.radius.md }]}
              accessibilityRole="button"
              accessibilityLabel={BAG_COPY.keepInBagAction}
            >
              <Text style={{ color: tokens.color.text, fontWeight: METRICS.fontWeight.bold }}>
                {BAG_COPY.keepInBagAction}
              </Text>
            </Pressable>
            <Pressable
              onPress={onYes}
              style={[
                styles.btn,
                styles.yesBtn,
                { backgroundColor: tokens.color.dangerFill, borderRadius: tokens.radius.md },
              ]}
              accessibilityRole="button"
              accessibilityLabel={BAG_COPY.removeFromBag}
            >
              <Text style={{ color: tokens.color.dangerOn, fontWeight: METRICS.fontWeight.extraBold }}>Remove</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: METRICS.space.lg,
  },
  card: {
    padding: METRICS.space.panelInset,
    gap: METRICS.space.sm,
  },
  title: { fontSize: METRICS.fontSize.detail, fontWeight: METRICS.fontWeight.extraBold },
  subtitle: { fontSize: METRICS.fontSize.supporting, lineHeight: METRICS.lineHeight.supporting },
  row: { flexDirection: 'row', gap: METRICS.space.controlInset, marginTop: METRICS.space.xs },
  btn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: METRICS.space.sm,
    borderWidth: 1,
    paddingHorizontal: METRICS.space.xs,
  },
  yesBtn: { borderWidth: 0 },
});
