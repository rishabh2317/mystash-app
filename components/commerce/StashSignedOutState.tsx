import { SignedOutLanding } from '@/components/status/SignedOutLanding';
import React from 'react';
import { BAG_COPY } from '@/src/ui/contracts';

const HERO = require('../../assets/images/my_stash_empty_state.png');
const HERO_BOUNDS = { width: 1215, height: 1295, visLeft: 92, visTop: 70, visWidth: 1062, visHeight: 1183 };

type Props = {
  onSignIn: () => void;
};

/**
 * My Stash signed-out empty state. Presentation only — parents own
 * the Sign in destination.
 */
export function StashSignedOutState({ onSignIn }: Props) {
  return <SignedOutLanding title={BAG_COPY.signInTitle} body={BAG_COPY.signInBody}
    onSignIn={onSignIn} source={HERO} bounds={HERO_BOUNDS} />;
}
