import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { ActionButton } from '@/components/ui/ActionButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/TextInput';
import { raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { createFieldColors } from '@/src/ui/createChrome';
import { CREATE_COPY } from '@/src/ui/createCopy';
import { MAX_STUDIO_PRODUCT_LINKS, parseStudioLinkInput, removeStudioLink } from '@/src/ui/createProductLinks';

type Props = {
  value: string;
  pending: boolean;
  disabled: boolean;
  onChange(value: string): void;
  onClose?: () => void;
  onSubmit(): void;
};

export function CreateProductLinks({ value, pending, disabled, onChange, onSubmit, onClose }: Props) {
  const tokens = useThemeTokens();
  const [pasting, setPasting] = useState(false);
  const [pasteError, setPasteError] = useState('');
  const links = parseStudioLinkInput(value);
  const locked = pending || disabled || pasting;
  const error = pasteError || links.error;
  const { placeholderTextColor, ...field } = createFieldColors(tokens, { invalid: !!error });

  async function paste() {
    setPasting(true);
    setPasteError('');
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (text) onChange(value.trim() ? value.trimEnd() + '\n' + text : text);
      else setPasteError('Copy a product link first.');
    } catch {
      setPasteError('Couldn’t read the clipboard. Paste directly into the field.');
    } finally {
      setPasting(false);
    }
  }

  return (
    <View style={{ gap: tokens.space.sm }}>
      <SectionHeader title={`Product links · ${links.urls.length}/${MAX_STUDIO_PRODUCT_LINKS}`}
        actionLabel={locked ? undefined : value ? 'Clear' : onClose ? 'Close' : undefined}
        actionAccessibilityLabel={value ? 'Clear product links' : 'Close product links'}
        onActionPress={() => { setPasteError(''); if (value) onChange(''); else onClose?.(); }} />
      <View style={[raisedCardChrome(tokens), { gap: tokens.space.sm, padding: tokens.space.cardPadding }]}>
        <TextInput
          accessibilityLabel="Affiliate or product links"
          accessibilityHint={error || 'Paste up to five links or a shared message.'}
          placeholder={CREATE_COPY.productSourceLinkPlaceholder}
          placeholderTextColor={placeholderTextColor}
          value={value}
          multiline
          textAlignVertical="top"
          editable={!locked}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(text) => { setPasteError(''); onChange(text); }}
          style={[typeStyle(tokens, 'body'), field, {
            borderWidth: tokens.stroke.thin, borderRadius: tokens.radius.md,
            padding: tokens.space.md, minHeight: 96, maxHeight: 192,
          }]}
        />
        <Text style={typeStyle(tokens, 'caption')}>Your original affiliate links are kept for tracking.</Text>
        {error && (pasteError || !links.entries.length) ? (
          <Text accessibilityRole="alert" style={[typeStyle(tokens, 'caption'), { color: tokens.color.danger }]}>
            {error}
          </Text>
        ) : null}
        {links.entries.map(({ id, host, value: raw }) => {
          const problem = links.errors[id];
          const duplicate = links.duplicates.includes(id);
          const label = 'Link ' + (id + 1) + ' · ' + (host || 'Invalid URL');
          return (
            <View key={id} style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs }}>
              <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
                <Text numberOfLines={1} style={typeStyle(tokens, 'tileTitle')}>{label}</Text>
                <Text numberOfLines={1} style={typeStyle(tokens, 'caption')}>{host ? raw.split(/[?#]/)[0] : 'Check the link in the field above.'}</Text>
                {problem ? <Text accessibilityRole="alert" style={[typeStyle(tokens, 'caption'),
                  { color: tokens.color.danger }]}>{problem}</Text> :
                  duplicate ? <Text style={typeStyle(tokens, 'caption')}>{CREATE_COPY.productLinkDuplicate}</Text> :
                  pending ? <Text style={typeStyle(tokens, 'caption')}>Checking product…</Text> : null}
              </View>
              {pending ? !duplicate && <ActivityIndicator color={tokens.color.primary} /> :
                <ActionButton label="Remove" minTouchHeight={44} variant="quiet" disabled={locked}
                  accessibilityLabel={'Remove ' + label} onPress={() => {
                    setPasteError('');
                    onChange(removeStudioLink(value, id));
                  }} />}
            </View>
          );
        })}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm }}>
          <ActionButton label="Paste" leadingIcon="clipboard-outline" variant="quiet" minTouchHeight={48}
            disabled={locked} onPress={() => void paste()} />
          <View style={{ flex: 1 }}>
            <ActionButton label={pending ? 'Extracting…' : links.urls.length > 1 ? CREATE_COPY.productSourceLinksAction : 'Extract product'}
              variant="filled" wrapLabel minTouchHeight={48} pending={pending}
              disabled={locked || !links.valid} onPress={onSubmit} />
          </View>
        </View>
      </View>
    </View>
  );
}
