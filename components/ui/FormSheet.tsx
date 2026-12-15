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
            borderTopLeftRadius: t.radius.xxl,
            borderTopRightRadius: t.radius.xxl,
            maxHeight: '90%',
            paddingHorizontal: t.space.lg,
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
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="close-outline" size={24} color={t.color.icon} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: t.space.md, paddingBottom: t.space.xs }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
