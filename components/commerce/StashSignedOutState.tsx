import { EmptyState } from '@/components/status/EmptyState';
import React from 'react';
import { FittedArtwork } from '@/components/status/FittedArtwork';
import { BAG_COPY } from '@/src/ui/contracts';

const HERO = require('../../assets/images/my_stash_empty_state.png');

type Props = {
  onSignIn: () => void;
};

/**
 * My Stash signed-out empty state. Presentation only — parents own
 * the Sign in destination.
 */
export function StashSignedOutState({ onSignIn }: Props) {
  return <EmptyState fill compact title={BAG_COPY.signInTitle} body={BAG_COPY.signInBody}
    action="Sign in" onAction={onSignIn} artwork={<FittedArtwork source={HERO} />} />;
}
