import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/ui/Text';
import { studioVideo } from '@/backend/src/pipeline/studioVideo';
import { getYouTubeThumbnailUrl } from '@/src/utils/videoUtils';
import { FIND_HEADER, mediaScrimGradient } from '@/src/theme/tokens';
import { ICON } from '@/src/theme/controls';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { appAlerts } from '@/src/ui/appAlert';

export function StudioVideoCard({ url, thumbnail, title }: {
  url: string; thumbnail?: string; title?: string;
}) {
  const t = useThemeTokens();
  const [failed, setFailed] = useState('');
  const video = studioVideo(url);
  if (!video) return null;
  const youtube = video.platform === 'youtube';
  const platform = youtube ? 'YouTube' : 'Instagram';
  const poster = thumbnail || (youtube ? getYouTubeThumbnailUrl(video.canonicalUrl, 'high') : null);
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={'Open video on ' + platform}
      onPress={() => void Linking.openURL(video.canonicalUrl).catch(() =>
        appAlerts.alert('Couldn’t open video', 'Check the link and try again.'))}
      style={({ pressed }) => ({ borderRadius: t.radius.card, overflow: 'hidden',
        aspectRatio: 16 / 9, width: '100%', alignItems: 'center', justifyContent: 'center',
        opacity: pressed ? t.motion.pressOpacity : 1 })}>
      <LinearGradient colors={FIND_HEADER.gradient} style={StyleSheet.absoluteFill} />
      {poster && failed !== poster && <Image source={{ uri: poster }} contentFit="cover"
        recyclingKey={poster} onError={() => setFailed(poster)} style={StyleSheet.absoluteFill} />}
      <LinearGradient {...mediaScrimGradient()} style={StyleSheet.absoluteFill} />
      <View style={{ width: 48, height: 48, borderRadius: t.radius.pill, alignItems: 'center',
        justifyContent: 'center', backgroundColor: t.overlay.scrim }}>
        <Ionicons name="play" color={FIND_HEADER.text} size={ICON.navigation} />
      </View>
      <View style={{ position: 'absolute', left: t.space.md, right: t.space.md, bottom: t.space.sm,
        flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Ionicons name={youtube ? 'logo-youtube' : 'logo-instagram'} color={FIND_HEADER.text} size={ICON.card}/>
        <Text numberOfLines={1} style={[typeStyle(t, 'tileTitle'), { color: FIND_HEADER.text, flex: 1 }]}>
          {title || (youtube ? 'YouTube video' : 'Instagram Reel')}
        </Text>
        <Ionicons name="open-outline" color={FIND_HEADER.text} size={ICON.inline} />
      </View>
    </Pressable>
  );
}
