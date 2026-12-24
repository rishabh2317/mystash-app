import { CardMediaFallback } from '@/components/ui/CardMediaFallback';
import { responsiveLayout } from '@/src/theme/responsive';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '@/components/ui/Text';
import { ICON } from '@/src/theme/controls';
import { FIND_HEADER, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import type { StudioStepId } from '@/src/ui/createStudioFlow';

export function CreatorPanel({ children }: React.PropsWithChildren) {
  const { space, radius } = useThemeTokens();
  return (
    <LinearGradient colors={FIND_HEADER.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.65 }}
      style={{ borderRadius: radius.feature, overflow: 'hidden', padding: space.roomyCardPadding, gap: space.sm }}>
      {children}
    </LinearGradient>
  );
}

const symbols = { video: 'play', products: 'pricetag', publish: 'paper-plane', drafts: 'document-text' } as const;

export function StudioIntro({ step, title, body }: { step: StudioStepId | 'drafts'; title: string; body: string }) {
  const tokens = useThemeTokens();
  const {textWidth} = responsiveLayout(useWindowDimensions());
  const { space, radius } = tokens;
  return (
    <CreatorPanel>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ flex: 1, gap: space.xxs }}>
          <Text accessibilityRole="header" style={[typeStyle(tokens, 'featuredTitle'), { color: FIND_HEADER.text }]}>{title}</Text>
          <Text style={[typeStyle(tokens, 'caption'), { color: FIND_HEADER.muted }]}>{body}</Text>
        </View>
        {textWidth >= 316 && (
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={{ width: 72, height: 76, alignItems: 'center', justifyContent: 'center' }}>
            {[18, 3, -12].map((angle, i) => (
              <View key={angle} style={{
                position: 'absolute', width: 46, height: 60, alignItems: 'center', justifyContent: 'center',
                borderRadius: radius.md, borderWidth: tokens.stroke.thin, borderColor: FIND_HEADER.outline,
                backgroundColor: i === 2 ? FIND_HEADER.markFill : FIND_HEADER.glass,
                transform: [{ translateX: (1 - i) * space.sm }, { rotate: `${angle}deg` }],
              }}>
                {i === 2 && <Ionicons name={symbols[step]} size={ICON.toolbar} color={FIND_HEADER.text} />}
              </View>
            ))}
          </View>
        )}
      </View>
    </CreatorPanel>
  );
}

/** Preserve the row size if a creator thumbnail is missing or expires. */
export function CreatorThumbnail({ uri, product = false }: { uri?: string | null; product?: boolean }) {
  const { mode, radius } = useThemeTokens();
  const [failed, setFailed] = useState<string | null>(null);
  const accent = PRIMARY_ACTION_COLORS[mode];
  return (
    <View style={{ width: 52, height: product ? 52 : 66, alignItems: 'center', justifyContent: 'center',
      overflow: 'hidden', borderRadius: radius.thumbnail, backgroundColor: accent.tint }}>
      {uri && failed !== uri
        ? <Image source={{ uri }} recyclingKey={uri} contentFit={product ? 'contain' : 'cover'}
            style={StyleSheet.absoluteFill} onError={() => setFailed(uri)} />
        : product ? <CardMediaFallback icon="bag-handle-outline" />
        : <Ionicons name="videocam-outline"  size={ICON.card} color={accent.ink} />}
    </View>
  );
}
