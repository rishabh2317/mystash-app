import React, { useState } from 'react';
import { ScrollView, View, type ImageSourcePropType } from 'react-native';

import { FittedArtwork } from '@/components/status/FittedArtwork';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { AUTH_COPY } from '@/src/auth/authErrors';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import type { ArtworkBounds } from '@/src/ui/artwork';

type Props = {
  title: string;
  body: string;
  source: ImageSourcePropType;
  bounds?: ArtworkBounds;
  onSignIn: () => void;
  secondary?: { label: string; onPress: () => void };
  footer?: React.ReactNode;
  header?: React.ReactNode;
};

export function SignedOutLanding({ title, body, source, bounds, onSignIn, secondary, footer, header }: Props) {
  const tokens = useThemeTokens();
  const [viewport, setViewport] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [detailsHeight, setDetailsHeight] = useState(0);
  const available = Math.max(0, viewport - headerHeight);
  const padding = available < 320 ? tokens.space.xs : tokens.space.md;
  const gap = tokens.space.sm;
  const inlineArt = viewport > 0 && available < 270;
  // Reserve the measured, font-scaled copy and controls before allocating any space to art.
  const artHeight = Math.max(0, Math.min(300, available * 0.52, available - detailsHeight - padding * 2 - gap));
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}
      onLayout={event => setViewport(event.nativeEvent.layout.height)}
      bounces={false} overScrollMode="never" showsVerticalScrollIndicator={false}>
      {header && <View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>{header}</View>}
      <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: padding,
        paddingHorizontal: tokens.space.md }}>
        <View style={{ width: '100%', maxWidth: 332, alignItems: 'center' }}>
          {!inlineArt && artHeight >= 32 && <View style={{ width: '100%', marginBottom: gap }}>
            <FittedArtwork source={source} bounds={bounds} maxHeight={artHeight} />
          </View>}
          <View onLayout={event => setDetailsHeight(event.nativeEvent.layout.height)}
            style={{ width: '100%', gap: tokens.space.md }}>
            <View style={{ flexDirection: inlineArt ? 'row' : 'column', alignItems: 'center', gap }}>
              {inlineArt && <View style={{ width: 54 }}>
                <FittedArtwork source={source} bounds={bounds} maxHeight={54} />
              </View>}
              <View style={{ flexShrink: 1, gap: tokens.space.xs }}>
                <Text accessibilityRole="header" style={[typeStyle(tokens, 'sectionTitle'), { textAlign: inlineArt ? 'left' : 'center' }]}>{title}</Text>
                <Text style={[typeStyle(tokens, 'caption'), { textAlign: inlineArt ? 'left' : 'center' }]}>{body}</Text>
              </View>
            </View>
            <View style={{ alignSelf: 'center', width: '100%', maxWidth: 288, gap: tokens.space.xxs }}>
              <ActionButton label={AUTH_COPY.signIn} onPress={onSignIn} variant="filled" wrapLabel minTouchHeight={48} />
              {secondary && <ActionButton label={secondary.label} onPress={secondary.onPress} variant="quiet" wrapLabel minTouchHeight={44} />}
            </View>
            {footer}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}
