import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { appFontFamily } from './appFont';

/** Android needs the loaded face name without a competing native weight. */
export function interTextStyle(style: StyleProp<TextStyle>): TextStyle {
  const { fontFamily, fontWeight, ...layout } = StyleSheet.flatten(style) ?? {};
  return {
    ...layout,
    fontFamily: fontFamily?.startsWith('Inter_') ? fontFamily : appFontFamily(fontWeight),
  };
}
