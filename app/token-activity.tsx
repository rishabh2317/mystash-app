import React, { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TokenBalanceCard } from '@/components/find/TokenBalanceCard';
import { TopBar } from '@/components/chrome/TopBar';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { FindFilterBar, type HistoryFilter } from '@/components/find/FindFilterBar';
import { TokenEntries } from '@/components/find/FindTokenActivity';
import { useAuth } from '@/contexts/AuthContext';
import { useFindTokenBalance } from '@/src/hooks/useFindTokenBalance';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import type { TokenFilter } from '@/src/services/findClient';
import { FIND_ROUTES } from '@/src/ui/find';

const activityFilters: HistoryFilter<TokenFilter>[] = [
  {id: 'all', label: 'All', icon: 'layers-outline'},
  {id: 'finds', label: 'Finds', icon: 'sparkles-outline'},
  {id: 'recharges', label: 'Recharges', icon: 'refresh-outline'},
];

function WalletActivity({owner,onBack}: {owner:string;onBack:()=>void}) {
  const t=useThemeTokens(), {balance,failed,refresh}=useFindTokenBalance(owner);
  const [filter,setFilter]=useState<TokenFilter>('all');
  if(failed)return <ActionButton label="Balance unavailable. Retry" variant="quiet" onPress={refresh}/>;
  if(!balance)return <ActivityIndicator accessibilityLabel="Loading balance" color={t.color.primary}/>;
  if(!balance.enabled)return <Text style={[typeStyle(t,'bodyMuted'),{margin:t.space.md}]}>Find tokens are unavailable for this account.</Text>;
  const header=<View style={{gap:t.space.xxs,paddingTop:t.space.xs}}>
    <TokenBalanceCard balance={balance}/>
    <FindFilterBar<TokenFilter> accessibilityLabel="Filter token activity" filters={activityFilters} selected={filter} onSelect={setFilter}/>
  </View>;
  return <TokenEntries key={filter} owner={owner} filter={filter} header={header} onEmptyAction={filter==='all'?onBack:()=>setFilter('all')}/>;
}
export default function TokenActivityScreen() {
  const {user,loading}=useAuth(), t=useThemeTokens(), router=useRouter();
  const back=()=>router.canGoBack()?router.back():router.replace(FIND_ROUTES.home);
  return <SafeAreaView edges={['left','right','bottom']} style={{flex:1,backgroundColor:t.color.canvasSoft}}>
    <TopBar title="Token activity" mode="page" showBack onBack={back}/>
    {user?<WalletActivity key={user.id} owner={user.id} onBack={back}/>:loading?<ActivityIndicator/>:
      <ActionButton variant="quiet" label="Sign in to view token activity" onPress={()=>router.replace(FIND_ROUTES.signIn)}/>}
  </SafeAreaView>;
}
