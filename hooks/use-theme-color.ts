import { useThemeMode } from '@/contexts/ThemeContext';

/** Compatibility for components using the original Expo colour names. */
export function useThemeColor(
  props: { light?: string; dark?: string },
  colorName: 'text' | 'background' | 'tint' | 'icon' | 'tabIconDefault' | 'tabIconSelected',
) {
  const { isLight, tokens: { color } } = useThemeMode();
  const override = isLight ? props.light : props.dark;
  return override ?? {
    text: color.text, background: color.canvas, tint: color.primary,
    icon: color.icon, tabIconDefault: color.tabInactive, tabIconSelected: color.primary,
  }[colorName];
}
