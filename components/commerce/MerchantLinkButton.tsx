import React from 'react';
import { CompactActionButton } from '@/components/ui/CompactActionButton';

export function MerchantLinkButton(props: { label: string; accessibilityLabel: string; onPress(): void; disabled?: boolean }) {
  return <CompactActionButton roomy {...props} role="link" />;
}
