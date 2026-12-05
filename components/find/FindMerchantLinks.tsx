import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import type { FindDetailRow } from '@/src/ui/findDetail';

type Listing = NonNullable<FindDetailRow['listingActions']>[number];

export function FindMerchantLinks({ listings, title, onOpen }: {
  listings: Listing[];
  title: string;
  onOpen(listing: Listing): void;
}) {
  const { tokens } = useThemeMode();
  const sharedNote = listings[0]?.qualification;
  const oneNote = listings.every(listing => listing.qualification === sharedNote);
  return (
    <View style={{ marginTop: tokens.space.sm, paddingTop: tokens.space.sm,
      borderTopWidth: tokens.stroke.thin, borderColor: tokens.color.divider }}>
      <Text style={typeStyle(tokens, 'tileMeta')}>Where to shop</Text>
      <MerchantBadges sources={listings.map(listing => listing.merchant)} />
      {listings.map(listing => (
        <Pressable key={listing.id} accessibilityRole="link"
          accessibilityLabel={`${listing.label} at ${listing.merchant}, ${title}. ${listing.qualification}`}
          onPress={() => onOpen(listing)}
          style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center',
            gap: tokens.space.sm, opacity: pressed ? tokens.motion.pressOpacity : 1 })}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[typeStyle(tokens, 'tileTitle'), { color: tokens.color.accent }]}>{listing.merchant}</Text>
            {!oneNote && <Text style={typeStyle(tokens, 'tileMeta')}>{listing.qualification}</Text>}
          </View>
          <Ionicons accessible={false} name="open-outline" size={16} color={tokens.color.accent} />
        </Pressable>
      ))}
      {oneNote && Boolean(sharedNote) && <Text style={typeStyle(tokens, 'tileMeta')}>{sharedNote}</Text>}
    </View>
  );
}
