import { ICON } from '@/src/theme/controls';
import React, { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { supabase } from '@/src/services/supabase';

const reasons = {
  spam: 'Spam or scam', impersonation: 'Impersonation', harassment: 'Harassment',
  unsafe: 'Unsafe content', other: 'Something else',
};

export function ProfileReportSheet({ target, username, onClose, onSent }: {
  target: string; username: string; onClose(): void; onSent(): void;
}) {
  const tokens = useThemeTokens();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);
  async function submit() {
    if (!reason || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setFailed(false);
    try {
      const { error } = await supabase.rpc('report_profile', { p_target: target, p_reason: reason });
      if (error) throw error;
      onSent();
    } catch {
      setFailed(true);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }
  return <Modal visible transparent animationType="slide" onRequestClose={() => { if (!pending) onClose(); }}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: tokens.overlay.scrim }}>
      <ScrollView style={{ flexGrow: 0, maxHeight: '90%', backgroundColor: tokens.color.canvas,
        borderTopLeftRadius: tokens.radius.sheet, borderTopRightRadius: tokens.radius.sheet }}
        contentContainerStyle={{ padding: tokens.space.lg, paddingBottom: Math.max(insets.bottom, tokens.space.lg), gap: tokens.space.sm }}>
        <Text accessibilityRole="header" style={typeStyle(tokens, 'sectionTitle')}>Report @{username}</Text>
        <Text style={typeStyle(tokens, 'bodyMuted')}>Choose a reason. Your report is private.</Text>
        {Object.entries(reasons).map(([key, label]) =>
          <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: reason === key }}
            disabled={pending} onPress={() => setReason(key)} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 46, gap: tokens.space.sm }}>
            <Ionicons name={key === reason ? 'radio-button-on' : 'radio-button-off'} size={ICON.toolbar} color={tokens.color.text} />
            <Text style={typeStyle(tokens, 'tileTitle')}>{label}</Text>
          </Pressable>)}
        {failed && <Text accessibilityRole="alert">Couldn’t send your report. Please try again.</Text>}
        <ActionButton label={pending ? 'Sending…' : 'Send report'} disabled={!reason || pending} onPress={submit} variant="filled" />
        <ActionButton label="Cancel" disabled={pending} onPress={onClose} variant="quiet" />
      </ScrollView>
    </View>
  </Modal>;
}
