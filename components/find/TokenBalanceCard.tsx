import React from 'react';
import { Pressable, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { TokenIcon, localDay, localTime, tokenCount } from './FindTokenActivity';
import { FIND_TOKEN_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import type { TokenBalance } from '@/src/services/findClient';

export function TokenBalanceCard({ balance, onPress }: {
  balance: Extract<TokenBalance, { enabled: true }>;
  onPress?: () => void;
}) {
  const t = useThemeTokens();
  const ink = FIND_TOKEN_COLORS[t.mode].ink;
  const total = tokenCount(balance.daily + balance.topup);
  const breakdown = `Daily balance ${balance.daily.toLocaleString()} · Top-ups ${balance.topup.toLocaleString()}`;
  const recharge = `${localDay(balance.nextRefill).toLowerCase()}, ${localTime(balance.nextRefill)}`;
  const card = (
    <LinearGradient colors={[FIND_TOKEN_COLORS[t.mode].tint,ink+'28']} start={{x:0,y:1}} end={{x:1,y:0}}
      style={{padding:t.space.md,borderRadius:t.radius.lg,flexDirection:'row',alignItems:'center',gap:t.space.sm}}>
      <View style={{flex:1,gap:t.space.xxs}}>
        <Text style={typeStyle(t,'caption')}>Available balance</Text>
        <Text style={[typeStyle(t,'emptyTitle'),{color:ink}]}>{total}</Text>
        <Text style={typeStyle(t,'tileMeta')}>{breakdown}</Text>
        <View style={{flexDirection:'row',alignItems:'center',gap:t.space.xxs}}><Ionicons name="time-outline" size={14} color={ink}/>
          <Text style={[typeStyle(t,'tileMeta'),{flexShrink:1}]}>Next recharge {recharge}</Text></View>
      </View>
      <View style={{padding:t.space.sm,borderRadius:t.radius.md,backgroundColor:t.color.surface}}><TokenIcon size={24} color={ink}/></View>
    </LinearGradient>
  );
  if (!onPress) return card;
  return <Pressable accessibilityRole="button" onPress={onPress}
    accessibilityLabel={`Available balance: ${total}. ${breakdown}. Next recharge ${recharge}.`}
    accessibilityHint="Opens token activity"
    style={({ pressed }) => ({ opacity: pressed ? t.motion.pressOpacity : 1 })}>
    {card}
  </Pressable>;
}
