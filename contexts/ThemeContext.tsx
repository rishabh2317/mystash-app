import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Extrapolate, interpolate, useSharedValue, withTiming, useDerivedValue } from 'react-native-reanimated';

import NativeShare from '@/modules/mystash-share';
import { DEFAULT_THEME_MODE, getThemeTokens, type ThemeModeName, type ThemeTokens } from '@/src/theme/tokens';

export type ThemeMode = ThemeModeName;

type ThemeContextValue = {
  mode: ThemeMode;
  isLight: boolean;
  tokens: ThemeTokens;
  toggleTheme: () => void;
  /**
   * 0 -> titanium, 1 -> nebula during a transition. Note: we also expose lightOpacity/darkOpacity
   * so Home Header / BottomDock can crossfade without a composition redesign.
   */
  transitionProgress: any;
  lightOpacity: any;
  darkOpacity: any;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeModeProvider({ children, initialMode = DEFAULT_THEME_MODE, colorOverrides }: {
  children: React.ReactNode;
  initialMode?: ThemeMode;
  colorOverrides?: Partial<ThemeTokens['color']>;
}) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  useEffect(() => { void NativeShare?.setThemeMode?.(mode).catch(() => undefined); }, [mode]);

  const transitionProgress = useSharedValue(1);
  const fromLight = useSharedValue(mode === 'titanium' ? 1 : 0);
  const toLight = useSharedValue(mode === 'titanium' ? 1 : 0);

  const lightOpacity = useDerivedValue(() => {
    return interpolate(transitionProgress.value, [0, 1], [fromLight.value, toLight.value], Extrapolate.CLAMP);
  });

  const darkOpacity = useDerivedValue(() => 1 - lightOpacity.value);

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = mode === 'titanium' ? 'nebula' : 'titanium';

    fromLight.value = mode === 'titanium' ? 1 : 0;
    toLight.value = next === 'titanium' ? 1 : 0;
    transitionProgress.value = 0;
    transitionProgress.value = withTiming(1, { duration: getThemeTokens(mode).motion.themeMs });

    setMode(next);
  }, [mode, fromLight, toLight, transitionProgress]);

  const tokens = useMemo(() => {
    const base = getThemeTokens(mode);
    return colorOverrides ? { ...base, color: { ...base.color, ...colorOverrides } } : base;
  }, [mode, colorOverrides]);
  const isLight = mode === 'titanium';

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      isLight,
      tokens,
      toggleTheme,
      transitionProgress,
      lightOpacity,
      darkOpacity,
    }),
    [mode, isLight, tokens, toggleTheme, transitionProgress, lightOpacity, darkOpacity],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useThemeMode() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useThemeMode must be used within ThemeModeProvider');
  return ctx;
}

