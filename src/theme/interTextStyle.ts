import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { APP_FONT, appFontFamily } from './appFont';

const registeredFaces = new Set<string>(Object.values(APP_FONT));

/** Android needs the loaded face name without a competing native weight. */
export function interTextStyle(style: StyleProp<TextStyle>): TextStyle {
  const { fontFamily, fontWeight, ...layout } = StyleSheet.flatten(style) ?? {};
  return {
    ...layout,
    fontFamily: fontFamily && registeredFaces.has(fontFamily) ? fontFamily : appFontFamily(fontWeight),
  };
}
