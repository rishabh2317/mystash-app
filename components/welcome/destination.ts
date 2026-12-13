import { FIND_ROUTES } from '@/src/ui/find';
import type { WelcomeDestination } from './Welcome';

export function welcomeDestination(target: WelcomeDestination, signedIn: boolean) {
  if (target === 'watch') return '/(tabs)/watch' as const;
  if (target === 'find') return FIND_ROUTES.home;
  if (!signedIn) return {
    pathname: FIND_ROUTES.profile,
    params: { intent: target === 'photo' ? 'FIND_PHOTO' : 'FIND_LINK' },
  } as const;
  return {pathname:FIND_ROUTES.capture, params:{start:target}} as const;
}
