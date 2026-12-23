import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { WalletSurface } from '@/components/find/WalletSurface';
import { Text } from '@/components/ui/Text';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { FIND_HEADER, PRIMARY_ACTION_COLORS, SETTINGS_IDENTITY_LAYOUT as layout } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { SETTINGS_COPY, settingsHandleLabel } from '@/src/ui/settingsHub';

type Props = {
  displayName: string;
  username: string;
  email?: string | null;
  avatarUrl?: string | null;
  onEditProfile: () => void;
  children?: React.ReactNode;
};

export function SettingsIdentityHeader({displayName, username, email, avatarUrl, onEditProfile, children}: Props) {
  const t = useThemeTokens();
  const {ink} = PRIMARY_ACTION_COLORS[t.mode];
  const handle = settingsHandleLabel(username);
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const avatar = {width:layout.leading, height:layout.leading, borderRadius:t.radius.lg};
  return (
    <WalletSurface>
      <Pressable onPress={onEditProfile} accessibilityRole="button"
        accessibilityLabel={[SETTINGS_COPY.editProfile,displayName,handle,email].filter(Boolean).join(', ')}
        style={({pressed}) => ({
          flexDirection:'row', alignItems:'center', gap:t.space.sm,
          paddingHorizontal:t.space.xs, paddingTop:t.space.xs, paddingBottom:t.space.md, opacity:pressed ? t.motion.pressOpacity : 1,
        })}>
        {avatarUrl && failedPhoto !== avatarUrl ? (
          <Image source={{uri:avatarUrl}} contentFit="cover" style={avatar}
            recyclingKey={avatarUrl} onError={() => setFailedPhoto(avatarUrl)} />
        ) : (
          <LinearGradient colors={[FIND_HEADER.gradient[2], PRIMARY_ACTION_COLORS[t.mode].fill]} start={{x:0,y:0}} end={{x:1,y:1}}
            style={[avatar,{alignItems:'center',justifyContent:'center'}]}>
            <Text style={[typeStyle(t,'emptyTitle'),{color:FIND_HEADER.text}]}>
              {Array.from(displayName)[0]?.toUpperCase()}
            </Text>
          </LinearGradient>
        )}
        <View style={{flex:1,minWidth:0,gap:t.space.xxs}}>
          <Text style={typeStyle(t,'chromeTitle')} numberOfLines={1}>{displayName}</Text>
          {handle ? <Text style={[typeStyle(t,'tileTitle'),{color:ink}]} numberOfLines={1}>{handle}</Text> : null}
          {email ? <Text style={typeStyle(t,'caption')} numberOfLines={1} ellipsizeMode="middle">{email}</Text> : null}
        </View>
        <View style={{width:layout.trailing,height:layout.trailing,borderRadius:t.radius.md,backgroundColor:t.color.surfaceRaised,
          alignItems:'center',justifyContent:'center'}}>
          <Ionicons name="pencil-outline" size={ICON.inline} color={ink}/>
        </View>
      </Pressable>
      {children}
    </WalletSurface>
  );
}
