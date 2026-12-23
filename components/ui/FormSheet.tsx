import { ICON } from '@/src/theme/controls';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';

/** Shared profile edit sheet. Keep inputs scrollable above the native keyboard. */
export function FormSheet({
  title,
  onClose,
  children,
}: React.PropsWithChildren<{ title: string; onClose(): void }>) {
  const t = useThemeTokens();
  const inset = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'android' ? 'height' : 'padding'}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: t.overlay.scrim }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: t.color.canvas,
            borderTopLeftRadius: t.radius.sheet,
            borderTopRightRadius: t.radius.sheet,
            maxHeight: '90%',
            paddingHorizontal: t.space.sheetGutter,
            paddingTop: t.space.xs,
            paddingBottom: Math.max(inset.bottom, t.space.md),
          }}
        >
          <View
            style={{
              alignSelf: 'center',
              width: 40,
              height: 4,
              borderRadius: t.radius.pill,
              backgroundColor: t.color.border,
            }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: t.space.xs }}>
            <Text accessibilityRole="header" style={[typeStyle(t, 'identityTitle'), { flex: 1 }]}>
              {title}
            </Text>
            <Pressable
              accessibilityLabel="Close dialog"
              accessibilityRole="button"
              onPress={onClose}
              style={{ width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="close-outline" size={ICON.toolbar} color={t.color.icon} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: t.space.sheetSectionGap, paddingBottom: t.space.xs }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
