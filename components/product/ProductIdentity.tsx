import { responsiveLayout } from '@/src/theme/responsive';
import React from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';
import { METRICS, outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { Text } from '@/components/ui/Text';

export function ProductIdentity({ title, brand, renderImage, children }: {
  title: string;
  brand?: string | null;
  renderImage(style: ViewStyle): React.ReactNode;
  children?: React.ReactNode;
}) {
  const { tokens } = useThemeMode();
  const {compact, stack} = responsiveLayout(useWindowDimensions());
  const side = compact ? 96 : 128;
  return <View style={{ flexDirection: stack ? 'column' : 'row', alignItems: 'flex-start', gap: tokens.space.md }}>
    <View style={{ ...outlineCardChrome(tokens), padding: METRICS.space.xxs, borderWidth: StyleSheet.hairlineWidth, borderRadius: tokens.radius.lg }}>
      {renderImage({ width: side, height: side, overflow: 'hidden', borderRadius: tokens.radius.md, backgroundColor: tokens.color.surfaceSubtle })}
    </View>
    <View style={{ flex: stack ? 0 : 1, minWidth: 0, alignSelf: 'stretch', gap: tokens.space.xxs }}>
      {brand ? <Text style={typeStyle(tokens, 'identityBrand')}>{brand}</Text> : null}
      <Text accessibilityRole="header" style={typeStyle(tokens, 'identityTitle')} numberOfLines={3}>{title}</Text>
      {children}
    </View>
  </View>;
}
