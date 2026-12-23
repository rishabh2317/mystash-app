import { findListingOffer, productPageOfferCta } from '@/src/ui/productPage';
import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import React from 'react';
import { View } from 'react-native';
import { MerchantLinkButton } from '@/components/commerce/MerchantLinkButton';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import type { FindDetailRow } from '@/src/ui/findDetail';

type Listing = NonNullable<FindDetailRow['listingActions']>[number];

export function FindMerchantLinks({
  listings,
  title,
  onOpen,
  disabled,
  exact,
}: {
  exact: boolean;
  listings: Listing[];
  disabled?: boolean;
  title: string;
  onOpen(listing: Listing): void;
}) {
  const { tokens } = useThemeMode();
  const sharedNote = listings[0]?.qualification;
  const oneNote = listings.every((listing) => listing.qualification === sharedNote);
  return (
    <View
      style={{
        marginTop: tokens.space.sm,
        paddingTop: tokens.space.sm,
        borderTopWidth: tokens.stroke.thin,
        borderColor: tokens.color.divider,
      }}
    >
      <Text style={typeStyle(tokens, 'tileMeta')}>Where to shop</Text>
      <MerchantBadges sources={listings.map((listing) => listing.merchant)} />
      {listings.map((listing) => {
        const label = productPageOfferCta(findListingOffer(listing, exact))!;
        return (
          <View
            key={listing.id}
            style={{
              minHeight: 46,
              flexDirection: 'row',
              alignItems: 'center',
              gap: tokens.space.sm,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[typeStyle(tokens, 'tileTitle'), { color: tokens.color.accent }]}>
                {listing.merchant}
              </Text>
              {!oneNote && <Text style={typeStyle(tokens, 'tileMeta')}>{listing.qualification}</Text>}
            </View>
            <MerchantLinkButton
              label={label}
              disabled={disabled}
              accessibilityLabel={`${label} at ${listing.merchant}, ${title}. ${listing.qualification}`}
              onPress={() => onOpen(listing)}
            />
          </View>
        );
      })}
      {oneNote && Boolean(sharedNote) && <Text style={typeStyle(tokens, 'tileMeta')}>{sharedNote}</Text>}
    </View>
  );
}
