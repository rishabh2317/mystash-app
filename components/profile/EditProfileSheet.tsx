import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { FormSheet } from '@/components/ui/FormSheet';
import { TextInput } from '@/components/ui/TextInput';

import { ActionButton } from '@/components/ui/ActionButton';
import { useThemeMode } from '@/contexts/ThemeContext';
import type { CreatorViewModel } from '@/src/types/creator';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

type Props = {
  visible: boolean;
  creator: CreatorViewModel;
  pending?: boolean;
  feedback?: React.ReactNode;
  onClose: () => void;
  onSave: (patch: { displayName: string; bio: string }) => void;
};

export function EditProfileSheet({ visible, creator, pending, feedback, onClose, onSave }: Props) {
  const { tokens } = useThemeMode();
  const [displayName, setDisplayName] = useState(creator.displayName ?? '');
  const [bio, setBio] = useState(creator.bio ?? '');

  useEffect(() => {
    if (!visible) return;
    setDisplayName(creator.displayName ?? '');
    setBio(creator.bio ?? '');
  }, [visible, creator.displayName, creator.bio]);

  if (!visible) return null;
  return (
    <FormSheet title={PERSONAL_PROFILE_COPY.editProfile} onClose={onClose}>
      <TextInput
        value={displayName}
        onChangeText={setDisplayName}
        placeholder="Display name"
        placeholderTextColor={tokens.color.textMuted}
        style={[
          styles.input,
          {
            color: tokens.color.text,
            borderColor: tokens.color.border,
            backgroundColor: tokens.color.surfaceSubtle,
            borderRadius: tokens.radius.md,
            paddingHorizontal: tokens.space.md,
            paddingVertical: tokens.space.sm,
            fontSize: tokens.fontSize.body,
          },
        ]}
      />
      <TextInput
        value={bio}
        onChangeText={setBio}
        placeholder="Bio"
        placeholderTextColor={tokens.color.textMuted}
        multiline
        style={[
          styles.input,
          styles.bio,
          {
            color: tokens.color.text,
            borderColor: tokens.color.border,
            backgroundColor: tokens.color.surfaceSubtle,
            borderRadius: tokens.radius.md,
            paddingHorizontal: tokens.space.md,
            paddingVertical: tokens.space.sm,
            fontSize: tokens.fontSize.body,
          },
        ]}
      />
      {feedback}
      <ActionButton
        variant="filled"
        label="Save"
        pending={pending}
        onPress={() => onSave({ displayName: displayName.trim(), bio: bio.trim() })}
      />
      <ActionButton variant="quiet" label="Cancel" onPress={onClose} disabled={pending} />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  bio: {
    minHeight: 88,
    textAlignVertical: 'top',
  },
});
