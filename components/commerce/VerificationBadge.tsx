import { CHROME } from '@/src/theme/palettes';
import { METRICS, RADII } from '@/src/theme/tokens';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import type { CatalogVerificationStatus } from '@/src/types/catalogProduct';

const LABELS: Record<CatalogVerificationStatus, string> = {
  VERIFIED: 'Verified',
  UNVERIFIED: 'Unverified',
  UNRESOLVED: 'Unresolved',
  RESOLVING: 'Resolving',
};

type Props = {
  status: CatalogVerificationStatus;
  isLight: boolean;
};

export function VerificationBadge({ status, isLight }: Props) {
  const [bg, fg] = CHROME[isLight ? 'titanium' : 'nebula'].verification[status];
  return (
    <View
      style={[styles.badge, { backgroundColor: bg }]}
      accessibilityRole="text"
      accessibilityLabel={`Verification status: ${LABELS[status]}`}
    >
      <Text style={[styles.text, { color: fg }]}>{LABELS[status]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: METRICS.space.xs,
    paddingVertical: METRICS.space.badgeInset,
    borderRadius: RADII.badge,
  },
  text: {
    fontSize: METRICS.fontSize.micro,
    fontWeight: METRICS.fontWeight.extraBold,
    letterSpacing: 0.3,
  },
});
