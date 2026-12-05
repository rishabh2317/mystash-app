import React from 'react';
import { Image, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { merchantArtwork } from '@/src/ui/merchantArtwork';
import { merchantProviders } from '@/src/ui/merchantProviders';

export function MerchantBadges({ sources }: { sources: readonly (string | null | undefined)[] }) {
  const { tokens } = useThemeMode();
  const providers = merchantProviders(sources);
  if (!providers.length) return null;
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={`Providers: ${providers.map(p => p.domain).join(', ')}`}
      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
      {providers.slice(0, 3).map(({ key, domain, artwork }, index) => (
        <View key={key} style={{ width: 24, height: 24, marginLeft: index ? -8 : 0, borderRadius: 12,
          borderWidth: 1.5, borderColor: tokens.color.surface, backgroundColor: artwork ? '#FFFFFF' : tokens.color.surfaceSubtle,
          alignItems: 'center', justifyContent: 'center' }}>
          {artwork ? <Image accessible={false} source={merchantArtwork[artwork]} resizeMode="contain" style={{ width: 15, height: 15 }} />
            : <Text style={[typeStyle(tokens, 'tileTitle'), { fontSize: 11, lineHeight: 16 }]}>{domain[0].toUpperCase()}</Text>}
        </View>
      ))}
      {providers.length > 1 && <Text style={[typeStyle(tokens, 'tileMeta'), { marginLeft: 5 }]}>{providers.length} providers</Text>}
    </View>
  );
}
