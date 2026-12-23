import React from 'react';
import { PrivateFindImage } from '@/components/find/PrivateFindImage';
import { CompactActionButton } from '@/components/ui/CompactActionButton';

function Unavailable({ onFailure }: { onFailure: () => void }) {
  React.useEffect(onFailure, [onFailure]);
  return null;
}

// Only private routes supply this slot. Keep the authenticated image and its fallback
// out of the public product model, including when the catalog photo fails to load.
export function usePrivateProductImage(id?: string, savedFinding = false, similarImage?: string) {
  const [failed, setFailed] = React.useState<string>();
  const fail = React.useCallback(() => setFailed(id), [id]);
  const unavailable = !!id && failed === id;
  const capture =
    id && !unavailable ? (
      <PrivateFindImage
        key={id}
        id={id}
        savedFinding={savedFinding}
        similarImage={similarImage}
        contentFit="contain"
        style={{ width: '100%', height: '100%' }}
        fallback={<Unavailable onFailure={fail} />}
      />
    ) : null;
  const retry = unavailable ? (
    <CompactActionButton
      label="Retry photo"
      accessibilityLabel="Retry private image"
      onPress={() => setFailed(undefined)}
    />
  ) : null;
  return { capture, retry };
}
