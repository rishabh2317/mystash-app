import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { Text } from '@/components/ui/Text';

export function ProductIdentity({ title, brand, renderImage, children }: {
  title: string;
  brand?: string | null;
  renderImage(style: ViewStyle): React.ReactNode;
  children?: React.ReactNode;
}) {
  const { tokens } = useThemeMode();
  return <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space.md }}>
    <View style={{ ...outlineCardChrome(tokens), padding: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: tokens.radius.lg }}>
      {renderImage({ width: 128, height: 128, overflow: 'hidden', borderRadius: tokens.radius.md, backgroundColor: tokens.color.surfaceSubtle })}
    </View>
    <View style={{ flex: 1, minWidth: 0, gap: tokens.space.xxs }}>
      {brand ? <Text style={typeStyle(tokens, 'identityBrand')}>{brand}</Text> : null}
      <Text accessibilityRole="header" style={typeStyle(tokens, 'identityTitle')} numberOfLines={3}>{title}</Text>
      {children}
    </View>
  </View>;
}
