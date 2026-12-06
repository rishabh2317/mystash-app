import { AppTabBar } from '@/components/chrome/AppTabBar';
import { useFirstLaunch } from '@/components/welcome/FirstLaunch';

export default function TabLayout() {
  const { phase } = useFirstLaunch();
  return <AppTabBar hideWatchBar={phase !== 'watch'} />;
}
