import React from 'react';
import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { raisedCardChrome, WALLET_SURFACE_GRADIENT } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';

/** Settings includes the identity row above the balance on the same surface. */
export function WalletSurface({children}: {children: React.ReactNode}) {
  const t = useThemeTokens();
  return (
    <View style={raisedCardChrome(t)}>
      <LinearGradient colors={WALLET_SURFACE_GRADIENT[t.mode]} start={{x:0,y:0}} end={{x:1,y:1}}
        style={{borderRadius:t.radius.lg, paddingHorizontal:t.space.xs, paddingTop:t.space.xs}}>
        {children}
      </LinearGradient>
    </View>
  );
}
