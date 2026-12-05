import React, { useState } from 'react';
import { View } from 'react-native';
import { TextInput } from '@/components/ui/TextInput';
import { Text } from '@/components/ui/Text';
import { ActionChoiceRow } from '@/components/ui/ActionChoiceRow';
import { ActionButton } from '@/components/ui/ActionButton';
import { TactileFilterChip } from '@/components/ui/TactileFilterChip';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import type { FindItem } from '@/src/services/findClient';
export function FindIntentEditor({ intent, busy, onSave }: { intent: FindItem['intent']; busy: boolean; onSave(value: FindItem['intent']): Promise<boolean> }) {
  const { tokens } = useThemeMode();
  const [draft,setDraft] = useState<FindItem['intent'] | null>(null);
  if (!draft) {
    const interest = intent.kind === 'both' ? 'Products and places' : intent.kind === 'product' ? 'Products' : intent.kind === 'place' ? 'Places' : null;
    return <ActionChoiceRow
      icon="create-outline"
      title={intent.note || interest ? 'Your private note' : 'Add a private note'}
      body={intent.note || interest || 'What caught your eye?'}
      disabled={busy}
      onPress={() => setDraft(intent)}
    />;
  }
  const changedElsewhere = intent.revision !== draft.revision;
  return <View style={{ padding: tokens.space.md, gap: tokens.space.sm, backgroundColor: tokens.color.surfaceSubtle, borderRadius: tokens.radius.md }}>
    <Text style={typeStyle(tokens,'sectionTitle')}>Your private note</Text>
    <Text style={typeStyle(tokens,'caption')}>What caught your eye?</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm }}>
      {(['product','place','both'] as const).map(kind => <TactileFilterChip key={kind} selected={draft.kind === kind} accessibilityRole="button" accessibilityState={{ selected: draft.kind === kind, disabled: busy }} disabled={busy}
        onPress={() => setDraft({ ...draft, kind: draft.kind === kind ? null : kind })}
        contentStyle={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: tokens.space.sm, paddingVertical: tokens.space.xs }}>
        <Text style={[typeStyle(tokens,'caption'), { color: tokens.color.text, fontFamily: draft.kind === kind ? tokens.fontFamily.medium : tokens.fontFamily.regular }]}>{kind === 'product' ? 'Products' : kind === 'place' ? 'Places' : 'Both'}</Text>
      </TactileFilterChip>)}
    </View>
    <TextInput value={draft.note ?? ''} onChangeText={note => setDraft({ ...draft,note })} editable={!busy} multiline maxLength={280} accessibilityLabel="Optional private note, 280 characters maximum"
      placeholder="What would you like to remember?" placeholderTextColor={tokens.color.textMuted}
      style={{ ...typeStyle(tokens,'body'), minHeight: 88, padding: tokens.space.sm, borderRadius: tokens.radius.md, borderWidth: tokens.stroke.thin, borderColor: tokens.color.border, backgroundColor: tokens.color.surface, color: tokens.color.text, textAlignVertical: 'top' }} />
    <Text style={typeStyle(tokens,'caption')}>{Array.from(draft.note ?? '').length}/280 · Only you can see this note.</Text>
    {changedElsewhere ? <View accessibilityRole="alert"><Text style={typeStyle(tokens,'bodyMuted')}>This note changed elsewhere. Your draft is still here.</Text><ActionButton wrapLabel minTouchHeight={48} label="Discard draft and use latest note" variant="quiet" onPress={() => setDraft(intent)} /></View> : null}
    <ActionButton wrapLabel minTouchHeight={48} label="Save note" pending={busy} disabled={changedElsewhere} onPress={() => { void onSave(draft).then(saved => { if (saved) setDraft(null); }); }} />
    <ActionButton wrapLabel minTouchHeight={48} label="Cancel editing" variant="quiet" disabled={busy} onPress={() => setDraft(null)} />
  </View>;
}
