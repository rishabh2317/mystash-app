import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useThemeMode } from '@/contexts/ThemeContext';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { hitSlopToMinTarget, MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';

export type OverflowMenuItem = {
  id: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  destructive?: boolean;
};

type Props = {
  items: OverflowMenuItem[];
  accessibilityLabel?: string;
  /** Vertical ⋮ (Instagram). Default horizontal ⋯. */
  orientation?: 'horizontal' | 'vertical';
  /**
   * Icon-only with no pill/circle chrome.
   * Defaults to bare so TopBar trailing matches public-profile language.
   */
  bare?: boolean;
  size?: number;
  trigger?: React.ReactNode;
  disabled?: boolean;
  deferUntilDismiss?: boolean;
};

const CONTROL_SIZE = 40;

/**
 * Chrome overflow: secondary page actions that must stay reachable without
 * competing with the page's primary controls.
 */
export function OverflowMenu({
  items,
  accessibilityLabel = 'More actions',
  orientation = 'horizontal',
  bare = true,
  size = CONTROL_SIZE,
  trigger, disabled = false, deferUntilDismiss = false,
}: Props) {
  const { tokens } = useThemeMode();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  if (items.length === 0) return null;

  return (
    <>
      <Pressable
        onPress={event => {event.stopPropagation();setOpen(true);}}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        accessibilityState={{ expanded: open, disabled }}
        hitSlop={hitSlopToMinTarget(size)}
        style={({ pressed }) => [
          styles.control,
          trigger ? {width:'auto', minWidth: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET} : {width:size,height:size},
          bare
            ? null
            : {
                backgroundColor: tokens.color.overlay,
                borderRadius: tokens.radius.pill,
              },
          {
            opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
          },
        ]}
      >
        {trigger ?? <Ionicons
          name={orientation === 'vertical' ? 'ellipsis-vertical' : 'ellipsis-horizontal'}
          size={size < CONTROL_SIZE ? ICON.inline : ICON.toolbar}
          color={tokens.color.icon}
        />}
      </Pressable>

      <Modal
        visible={open}
        animationType="fade"
        transparent
        onDismiss={() => {
          const action = pending.current;
          pending.current = null;
          action?.();
        }}
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          style={[styles.backdrop, { backgroundColor: tokens.overlay.scrim }]}
          onPress={() => setOpen(false)}
          accessibilityLabel="Dismiss menu"
        >
          <View
            style={[
              styles.sheet,
              {
                marginBottom: Math.max(insets.bottom, tokens.space.md),
                marginHorizontal: tokens.space.md,
                backgroundColor: tokens.color.canvasSoft,
                borderColor: tokens.color.border,
                borderRadius: tokens.radius.xl,
              },
            ]}
          >
            {items.map((item, index) => (
              <Pressable
                key={item.id}
                onPress={event => {
                  event.stopPropagation();
                  setOpen(false);
                  if (deferUntilDismiss && Platform.OS === 'ios') pending.current = item.onPress;
                  else item.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                style={({ pressed }) => [
                  styles.item,
                  {
                    paddingHorizontal: tokens.space.md,
                    paddingVertical: tokens.space.sm,
                    gap: tokens.space.sm,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: tokens.color.divider,
                    opacity: controlOpacity(
                      resolveControlPhase({ pressed }),
                      tokens.motion.pressOpacity,
                    ),
                  },
                ]}
              >
                <Ionicons
                  name={item.icon}
                  size={ICON.inline}
                  color={item.destructive ? tokens.color.danger : tokens.color.text}
                />
                <Text
                  style={{
                    color: item.destructive ? tokens.color.danger : tokens.color.text,
                    fontSize: tokens.fontSize.body,
                    lineHeight: tokens.lineHeight.body,
                    fontWeight: tokens.fontWeight.semibold,
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  control: {
    width: CONTROL_SIZE,
    height: CONTROL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
