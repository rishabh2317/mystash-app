// Nunito reads lighter than Inter at the same size. Keep the five roles one step heavier on mobile.
const mobile = process.env.EXPO_OS === 'android' || process.env.EXPO_OS === 'ios';
export const APP_FONT = {
  regular: mobile ? 'Nunito_500Medium' : 'Inter_400Regular',
  medium: mobile ? 'Nunito_600SemiBold' : 'Inter_500Medium',
  semibold: mobile ? 'Nunito_700Bold' : 'Inter_600SemiBold',
  bold: mobile ? 'Nunito_800ExtraBold' : 'Inter_700Bold',
  extraBold: mobile ? 'Nunito_900Black' : 'Inter_800ExtraBold',
} as const;

export type AppFontWeightKey = keyof typeof APP_FONT;

/** Map RN fontWeight tokens to the matching registered face (needed on Android). */
export function appFontFamily(
  weight?: string | number | null,
): (typeof APP_FONT)[AppFontWeightKey] {
  const w = String(weight ?? '400');
  if (w === '500') return APP_FONT.medium;
  if (w === '600') return APP_FONT.semibold;
  if (w === 'bold' || w === '700') return APP_FONT.bold;
  if (w === '800' || w === '900') return APP_FONT.extraBold;
  return APP_FONT.regular;
}

/**
 * Style helper for the app font. Do NOT combine with fontWeight — expo-google-fonts
 * faces already encode weight; adding fontWeight makes RN fall back to system UI.
 */
export function appType(
  weight: AppFontWeightKey = 'regular',
): { fontFamily: (typeof APP_FONT)[AppFontWeightKey] } {
  return { fontFamily: APP_FONT[weight] };
}
