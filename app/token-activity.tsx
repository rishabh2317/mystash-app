import React, { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { TopBar } from '@/components/chrome/TopBar';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { FindFilterBar, type HistoryFilter } from '@/components/find/FindFilterBar';
import { TokenEntries, TokenIcon, localDay, localTime, tokenCount } from '@/components/find/FindTokenActivity';
import { useAuth } from '@/contexts/AuthContext';
import { useFindTokenBalance } from '@/src/hooks/useFindTokenBalance';
import { FIND_TOKEN_COLORS } from '@/src/theme/tokens';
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
  const ink=FIND_TOKEN_COLORS[t.mode].ink;
  const header=<View style={{gap:t.space.sm}}>
    <LinearGradient colors={[FIND_TOKEN_COLORS[t.mode].tint,ink+'28']} start={{x:0,y:1}} end={{x:1,y:0}}
      style={{padding:t.space.md,borderRadius:t.radius.lg,flexDirection:'row',alignItems:'center',gap:t.space.sm}}>
      <View style={{flex:1,gap:t.space.xxs}}>
        <Text style={typeStyle(t,'caption')}>Available balance</Text>
        <Text style={[typeStyle(t,'emptyTitle'),{color:ink}]}>{tokenCount(balance.daily+balance.topup)}</Text>
        <View style={{flexDirection:'row',alignItems:'center',gap:t.space.xxs}}><Ionicons name="time-outline" size={14} color={ink}/>
          <Text style={[typeStyle(t,'tileMeta'),{flexShrink:1}]}>Next recharge {localDay(balance.nextRefill).toLowerCase()}, {localTime(balance.nextRefill)}</Text></View>
      </View>
      <View style={{padding:t.space.sm,borderRadius:t.radius.md,backgroundColor:t.color.surface}}><TokenIcon size={24} color={ink}/></View>
    </LinearGradient>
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
