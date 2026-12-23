import { responsiveLayout } from '@/src/theme/responsive';
import React, { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/TextInput';
import { BUTTON, ICON } from '@/src/theme/controls';
import { raisedCardChrome } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { createFieldColors } from '@/src/ui/createChrome';

export function AuthIntro({ title, body, artwork }: {
  title: string;
  body: string;
  artwork: React.ReactNode;
}) {
  const tokens = useThemeTokens();
  const { color, space, fontFamily } = tokens;
  const {stack} = responsiveLayout(useWindowDimensions());
  return (
    <LinearGradient colors={[color.primarySurface, color.canvasSoft]} start={{ x: 1, y: 0 }}
      end={{ x: 0, y: 1 }} style={{ borderRadius: tokens.radius.feature, padding: space.md,
        flexDirection: stack ? 'column-reverse' : 'row', alignItems: stack ? 'flex-start' : 'center', gap: space.sm }}>
      <View style={{ flex: stack ? 0 : 1, gap: space.xs }}>
        <Text accessibilityRole="header" style={[typeStyle(tokens, 'featuredTitle'), {fontFamily: fontFamily.extraBold}]}>{title}</Text>
        <Text style={typeStyle(tokens, 'bodyMuted')}>{body}</Text>
      </View>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {artwork}
      </View>
    </LinearGradient>
  );
}

export function AuthPanel({ children }: React.PropsWithChildren) {
  const tokens = useThemeTokens();
  return <View style={[raisedCardChrome(tokens), {
    padding: tokens.space.roomyCardPadding, gap: tokens.space.md,
  }]}>{children}</View>;
}

export function AuthField({
  label,
  value,
  onChangeText,
  placeholder,
  icon,
  trailing,
  secureTextEntry,
  keyboardType,
  autoCapitalize,
  autoComplete,
  editable,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  trailing?: React.ReactNode;
  secureTextEntry?: boolean;
  keyboardType?: 'email-address' | 'default';
  autoCapitalize?: 'none' | 'words';
  autoComplete?: 'email' | 'password' | 'new-password' | 'name';
  editable?: boolean;
}) {
  const tokens = useThemeTokens();
  const field = createFieldColors(tokens);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: tokens.space.xs }}>
      <Text style={typeStyle(tokens, 'tileTitle')}>{label}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.space.sm,
          minHeight: BUTTON.touchTarget,
          paddingHorizontal: tokens.space.md,
          borderWidth: 1,
          borderColor: focused ? tokens.color.primary : tokens.color.border,
          backgroundColor: focused ? field.backgroundColor : tokens.color.surfaceSubtle,
          borderRadius: tokens.radius.input,
        }}
      >
        <Ionicons name={icon} size={ICON.inline} color={focused ? tokens.color.primary : tokens.color.textMuted} />
        <TextInput
          accessibilityLabel={label}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={tokens.color.textMuted}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          autoCorrect={false}
          editable={editable}
          style={{
            flex: 1, minWidth: 0,
            color: field.color,
            fontFamily: tokens.fontFamily.regular,
            fontSize: tokens.fontSize.body,
            lineHeight: tokens.lineHeight.body,
            paddingVertical: tokens.space.sm,
          }}
        />
        {trailing}
      </View>
    </View>
  );
}
