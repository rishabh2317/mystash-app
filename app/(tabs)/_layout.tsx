import { AppTabBar } from '@/components/chrome/AppTabBar';
import { useFirstLaunch } from '@/components/welcome/FirstLaunch';

import { FindTabActionProvider } from '@/components/find/FindTabActions';

export default function TabLayout() {
  const { phase } = useFirstLaunch();
  return <FindTabActionProvider><AppTabBar hideWatchBar={phase !== 'watch'} /></FindTabActionProvider>;
}
