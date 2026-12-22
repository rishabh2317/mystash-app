import React from 'react';
import { Image, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { merchantArtwork } from '@/src/ui/merchantArtwork';
import { merchantProviders, type MerchantProvider } from '@/src/ui/merchantProviders';

const monograms = [
  ['#E4DDF8', '#503780'], ['#D4EDE8', '#185A51'], ['#FFE6CD', '#7B441D'],
  ['#DCEAFF', '#305589'], ['#FADFE5', '#79364C'],
] as const;

export function MerchantBadgeStack({ providers, compact = false, badgeSize, countColor }: { providers: MerchantProvider[]; compact?: boolean; badgeSize?: number; countColor?: string }) {
  const { tokens } = useThemeMode();
  if (!providers.length) return null;
  const limit = compact ? 2 : 3;
  const size = badgeSize ?? (compact ? 18 : 21);
  const count = providers.length > limit ? '+' + (providers.length - limit) : '';
  return (
    <View accessible={!compact} accessibilityRole="text" accessibilityLabel={`Providers: ${providers.map(p => p.domain).join(', ')}`}
      importantForAccessibility={compact ? 'no-hide-descendants' : 'auto'}
      style={{ flexDirection: 'row', alignItems: 'center' }}>
      {providers.slice(0, limit).map(({ key, domain, artwork }, index) => {
        const hash = Array.from(domain).reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 0);
        const [background, color] = monograms[hash % monograms.length];
        return <View key={key} style={{ width: size, height: size, marginLeft: index ? -6 : 0, borderRadius: size / 2,
          backgroundColor: artwork ? '#FFFFFF' : background,
          alignItems: 'center', justifyContent: 'center' }}>
          {artwork ? <Image accessible={false} source={merchantArtwork[artwork]} resizeMode="contain" style={{ width: size - 7, height: size - 7 }} />
            : <Text allowFontScaling={false} style={[typeStyle(tokens, 'tileTitle'), { color, fontSize: 11, lineHeight: 15 }]}>{domain[0].toUpperCase()}</Text>}
        </View>;
      })}
      {!!count && <Text style={[typeStyle(tokens, 'tileMeta'), { marginLeft: 3 }, countColor ? { color: countColor } : null]}>{count}</Text>}
    </View>
  );
}

export function MerchantBadges({ sources, compact, badgeSize }: { badgeSize?: number; compact?: boolean; sources: readonly (string | null | undefined)[] }) {
  return <MerchantBadgeStack badgeSize={badgeSize} compact={compact} providers={merchantProviders(sources)} />;
}
