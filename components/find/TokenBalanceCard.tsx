import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Pressable, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { Text } from '@/components/ui/Text';
import { compactTokenCount, localDay, localTime, tokenCount } from '@/components/find/FindTokenActivity';
import { FIND_HEADER as ink, FIND_TOKEN_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import type { TokenBalance } from '@/src/services/findClient';
import { TokenArtwork } from './TokenArtwork';

function WalletPlaceholder({variant, width}: {
  variant: 'emptyTitle' | 'chromeTitle' | 'tileTitle';
  width: number;
}) {
  const t = useThemeTokens();
  const {lineHeight, fontSize} = typeStyle(t, variant);
  return (
    <View style={{height:lineHeight, width, maxWidth:'100%', justifyContent:'center'}}>
      <SkeletonBlock height={fontSize} radius={t.radius.sm}
        style={{backgroundColor:variant === 'tileTitle' ? t.color.divider : ink.outline}}/>
    </View>
  );
}

export function TokenBalanceCard({balance, onPress, onRetry}: {
  balance: Extract<TokenBalance, {enabled:true}> | undefined;
  onRetry?: () => void;
  onPress?: () => void;
}) {
  const t = useThemeTokens();
  const colors = FIND_TOKEN_COLORS[t.mode];
  const count = balance ? balance.daily + balance.topup : undefined;
  const daily = balance?.daily.toLocaleString(), extra = balance?.topup.toLocaleString();
  const recharge = balance && `${localDay(balance.nextRefill)}, ${localTime(balance.nextRefill)}`;
  const row = {flexDirection:'row',alignItems:'center',gap:t.space.xxs} as const;
  const loading = !balance && !onRetry;
  const label = onRetry ? 'Balance unavailable. Retry' : count === undefined ? 'Loading token balance'
    : `${tokenCount(count)} available. Daily balance ${daily}. Top-ups ${extra}. Next recharge ${recharge}.`;
  const action = onRetry ?? onPress;
  const content = (
    <>
      <LinearGradient colors={[ink.gradient[1],colors.fill]} start={{x:0,y:0}} end={{x:1,y:0.6}}
        style={{borderRadius:t.radius.md, paddingHorizontal:t.space.md, overflow:'hidden'}}>
        <View style={[row,{minHeight:82}]}>
          <View style={{flex:1,paddingVertical:t.space.sm,gap:t.space.xxs}}>
            <View style={row}>
              <Text style={[typeStyle(t,'tileTitle'),{color:ink.muted,flexShrink:1}]}>Available balance</Text>
              {onPress && <Ionicons name="chevron-forward" size={ICON.chevron} color={ink.muted}/>}
            </View>
            {loading ? <WalletPlaceholder variant="emptyTitle" width={128}/> :
            <Text adjustsFontSizeToFit numberOfLines={1} minimumFontScale={0.72}
              style={[typeStyle(t,'emptyTitle'),{color:ink.text}]}>{count === undefined ? '—' : compactTokenCount(count)}</Text>}
          </View>
          <View style={{width:'38%',maxWidth:132,height:82}}><TokenArtwork/></View>
        </View>
        <View style={{flexDirection:'row',borderTopWidth:t.stroke.thin,borderColor:ink.markEdge,paddingVertical:t.space.sm}}>
          {([['sunny-outline','Daily balance',daily],['layers-outline','Top-ups',extra]] as const).map(([icon,label,value],i)=>(
            <View key={label} style={{flex:1,gap:t.space.xxs,borderLeftWidth:i?t.stroke.thin:0,
              borderColor:ink.markEdge,paddingLeft:i?t.space.md:0}}>
              <View style={row}>
                <Ionicons name={icon} size={ICON.compact} color={ink.accent}/>
                <Text style={[typeStyle(t,'caption'),{color:ink.muted,flexShrink:1}]}>{label}</Text>
              </View>
              {loading ? <WalletPlaceholder variant="chromeTitle" width={i ? 44 : 72}/> :
                <Text style={[typeStyle(t,'chromeTitle'),{color:ink.text}]}>{value ?? '—'}</Text>}
            </View>
          ))}
        </View>
      </LinearGradient>
      <View style={[row,{paddingVertical:t.space.sm,paddingHorizontal:t.space.xs,gap:t.space.xs,flexWrap:'wrap'}]}>
        <Ionicons name={onRetry ? 'refresh-outline' : 'time-outline'} size={ICON.compact} color={colors.ink}/>
        <Text style={[typeStyle(t,'caption'),{flexGrow:1}]}>{onRetry ? 'Balance unavailable' : 'Next recharge'}</Text>
        {loading ? <WalletPlaceholder variant="tileTitle" width={144}/> :
          <Text style={[typeStyle(t,'tileTitle'),{color:colors.ink}]}>{onRetry ? 'Retry' : recharge}</Text>}
      </View>
    </>
  );
  return action ? (
    <Pressable onPress={action} accessibilityState={{busy:loading}} accessibilityRole="button" accessibilityLabel={label}
      accessibilityHint={onRetry ? 'Retries loading the balance' : 'Opens token activity'} style={({pressed})=>({opacity:pressed?t.motion.pressOpacity:1})}>
      {content}
    </Pressable>
  ) : <View accessible accessibilityLabel={label}>{content}</View>;
}
