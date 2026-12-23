import { BRAND_ART } from '@/src/theme/palettes';
import { merchantBadgeLayout } from '@/src/ui/merchantBadgeLayout';
import React from 'react';
import { Image, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { merchantArtwork } from '@/src/ui/merchantArtwork';
import { merchantProviders, type MerchantProvider } from '@/src/ui/merchantProviders';

const { monograms } = BRAND_ART;

export function MerchantBadgeStack({ providers, compact = false, badgeSize, countColor }: { providers: MerchantProvider[]; compact?: boolean; badgeSize?: number; countColor?: string }) {
  const { tokens } = useThemeMode();
  if (!providers.length) return null;
  const limit = compact ? 2 : 3;
  const size = badgeSize ?? (compact ? 18 : 21);
  const { artworkSize, overlap, initialSize } = merchantBadgeLayout(size);
  const count = providers.length > limit ? '+' + (providers.length - limit) : '';
  return (
    <View accessible={!compact} accessibilityRole="text" accessibilityLabel={`Providers: ${providers.map(p => p.domain).join(', ')}`}
      importantForAccessibility={compact ? 'no-hide-descendants' : 'auto'}
      style={{ flexDirection: 'row', alignItems: 'center' }}>
      {providers.slice(0, limit).map(({ key, domain, artwork }, index) => {
        const mark = artwork && merchantArtwork[artwork];
        const hash = Array.from(domain).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
        const [background, color] = monograms[hash % monograms.length];
        return <View key={key} style={{ width: size, height: size, marginLeft: index ? -overlap : 0, borderRadius: size / 2,
          backgroundColor: mark ? BRAND_ART.logoPaper : background,
          borderWidth: tokens.stroke.hairline, borderColor: tokens.color.divider,
          alignItems: 'center', justifyContent: 'center' }}>
          {mark ? <Image accessible={false} source={mark} resizeMode="contain" style={{ width: artworkSize, height: artworkSize }} />
            : <Text allowFontScaling={false} style={[typeStyle(tokens, 'tileTitle'), { color, fontSize: initialSize, lineHeight: artworkSize }]}>{(domain.match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase()}</Text>}
        </View>;
      })}
      {!!count && <Text style={[typeStyle(tokens, 'tileMeta'), { marginLeft: tokens.space.xxs }, countColor ? { color: countColor } : null]}>{count}</Text>}
    </View>
  );
}

export function MerchantBadges({ sources, compact, badgeSize }: { badgeSize?: number; compact?: boolean; sources: readonly (string | null | undefined)[] }) {
  return <MerchantBadgeStack badgeSize={badgeSize} compact={compact} providers={merchantProviders(sources)} />;
}
