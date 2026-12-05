import { Stack } from 'expo-router';
import { TopBar } from '@/components/chrome/TopBar';
import { CREATE_STACK_TITLES } from '@/src/ui/createCopy';
import { SETTINGS_COPY } from '@/src/ui/settingsHub';

export const unstable_settings = { initialRouteName: 'index' };

export default function NotificationStack() {
  return <Stack screenOptions={{headerShown:false}}>
    {(['settings','review'] as const).map(name => <Stack.Screen key={name} name={name} options={{
      headerShown:true,
      header:({navigation,options}) => <TopBar mode="page" showBack onBack={() => navigation.goBack()}
        title={name === 'review' ? CREATE_STACK_TITLES.editor : SETTINGS_COPY.title}
        trailing={options.headerRight?.({canGoBack:true} as never)}/>,
    }}/>)}
  </Stack>;
}
