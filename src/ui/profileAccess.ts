import type { CreatorStatus } from '@/src/types/creator';

/** Private by default, including while account data is loading. */
export function profileAccess(status?: CreatorStatus) {
  return {
    creator: status === 'ACTIVE',
    canSetUp: status === 'NONE' || status === 'ONBOARDING',
  };
}
