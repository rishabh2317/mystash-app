import { BRAND_ART } from '@/src/theme/palettes';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { merchantArtwork } from '@/src/ui/merchantArtwork';
import { openBrowserAsync, WebBrowserPresentationStyle } from 'expo-web-browser';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { IMMERSIVE_TOKENS, FIND_HEADER } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import {
  buildCollectionPreviewVideo,
  collectionMediaFrameSize,
  collectionMediaSourceUrl,
  collectionMediaWatchLinkLabel,
  COLLECTION_YOUTUBE_CROP_SCALE,
  type CollectionMediaReferenceModel,
} from '@/src/ui/collectionLayout';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { FEED_MIN_HIT_TARGET } from '@/src/ui/feedA11y';
import { instagramPreviewUrl, INSTAGRAM_PREVIEW_SCRIPT } from '@/src/utils/collectionPreview';
import { getVideoUrlInfo } from '@/src/utils/videoUtils';
import {
  buildYoutubeWebHtml,
  extractYoutubeVideoIdFromUrl,
  resolveYoutubeParentOrigin,
} from '@/src/utils/youtubeWebViewEmbed';

type Props = {
  media: CollectionMediaReferenceModel;
  collection: CollectionDetailViewModel;
  /** Pause/unmount embed when the Collection route loses focus. */
  isActive?: boolean;
};

/**
 * Portrait editorial presentation of the source Reel — immersive media only.
 * No play/mute overlay chrome; embed auto-starts when focused.
 */
export function CollectionMediaReference({ media, collection, isActive = true }: Props) {
  const { tokens } = useThemeMode();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const [ready, setReady] = useState(false);

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { width: playerWidth, height: playerHeight } = collectionMediaFrameSize({
    screenWidth,
    screenHeight,
  });
  const previewVideo = useMemo(() => buildCollectionPreviewVideo(collection), [collection]);
  const posterUri = previewVideo?.thumbnail || media.posterUrl || null;

  const urlInfo = previewVideo?.url ? getVideoUrlInfo(previewVideo.url) : null;
  const embedUrl = previewVideo?.embed_url ?? media.embedUrl;
  const canEmbed =
    isActive &&
    Boolean(embedUrl) &&
    Boolean(urlInfo?.isValid) &&
    (urlInfo?.platform === 'youtube' || urlInfo?.platform === 'instagram');

  const parentOrigin = useMemo(() => resolveYoutubeParentOrigin(), []);
  const youtubeId = embedUrl ? extractYoutubeVideoIdFromUrl(embedUrl) : null;
  const youtubeHtml = useMemo(
    () =>
      youtubeId && embedUrl
        ? buildYoutubeWebHtml(youtubeId, parentOrigin, COLLECTION_YOUTUBE_CROP_SCALE, {
            loop: true,
            preview: true,
          })
        : null,
    [youtubeId, embedUrl, parentOrigin],
  );
  const instagramUrl = urlInfo?.platform === 'instagram' && embedUrl ? instagramPreviewUrl(embedUrl) : null;
  const source = useMemo(() => {
    if (instagramUrl) return {uri: instagramUrl};
    if (urlInfo?.platform === 'youtube' && youtubeHtml) return {html: youtubeHtml, baseUrl: parentOrigin + '/'};
    return null;
  }, [instagramUrl, youtubeHtml, parentOrigin, urlInfo?.platform]);

  useEffect(() => {
    setReady(false);
    fadeAnim.setValue(0);
    return () => fadeAnim.stopAnimation();
  }, [source, canEmbed, fadeAnim]);

  useEffect(() => {
    if (!ready) return;
    const animation = Animated.timing(fadeAnim, {
      toValue: 1, duration: tokens.motion.thumbnailFadeMs, useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [ready, fadeAnim, tokens.motion.thumbnailFadeMs]);

  return (
    <View
      style={[
        styles.frame,
        {
          width: playerWidth,
          height: playerHeight,
          borderRadius: tokens.radius.xl,
          backgroundColor: IMMERSIVE_TOKENS.stage,
          borderColor: FIND_HEADER.outline,
        },
      ]}
    >
      {posterUri ? (
        <Image source={{ uri: posterUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : null}
      {canEmbed && source ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.playerLayer, {opacity: ready ? fadeAnim : 0}]}
        >
          <WebView
            key={embedUrl}
            source={source}
            style={styles.webView}
            originWhitelist={['*']}
            injectedJavaScript={instagramUrl ? INSTAGRAM_PREVIEW_SCRIPT : undefined}
            onMessage={({nativeEvent}) => {
              if (nativeEvent.data === 'firstFrame') setReady(true);
            }}
            onLoadStart={() => setReady(false)}
            onError={() => setReady(false)}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowsFullscreenVideo={false}
            allowsPictureInPictureMediaPlayback={false}
            scrollEnabled={false}
            bounces={false}
            androidLayerType="hardware"
            userAgent="Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1"
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

export function CollectionSourceLink({ media }: Pick<Props, 'media'>) {
  const { tokens } = useThemeMode();
  const url = collectionMediaSourceUrl(media);
  const label = collectionMediaWatchLinkLabel(media.platform);
  if (!url || !label) return null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => void openBrowserAsync(url, { presentationStyle: WebBrowserPresentationStyle.AUTOMATIC })}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'flex-start',
        minHeight: FEED_MIN_HIT_TARGET,
        maxWidth: '100%',
        backgroundColor: FIND_HEADER.glass,
        borderColor: FIND_HEADER.outline,
        borderWidth: tokens.stroke.hairline,
        borderRadius: tokens.radius.md,
        gap: tokens.space.xs,
        paddingHorizontal: tokens.space.xs,
        paddingVertical: tokens.space.xs,
        opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
      })}
    >
      {media.platform === 'instagram' ? (
        <LinearGradient
          accessible={false}
          colors={BRAND_ART.instagram}
          start={{ x: 0, y: 1 }}
          end={{ x: 0.9, y: 0 }}
          style={styles.instagram}
        >
          <Ionicons accessible={false} name="logo-instagram" size={16} color={IMMERSIVE_TOKENS.text} />
        </LinearGradient>
      ) : (
        <Image accessible={false} source={merchantArtwork.youtube} contentFit="contain" style={{width: 22, height: 22}} />
      )}
      <Text style={[typeStyle(tokens, 'link'), { flexShrink: 1, color: FIND_HEADER.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  instagram: {
    width: 19, height: 19, borderRadius: 5,
    alignItems: 'center', justifyContent: 'center',
  },
  frame: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  playerLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  webView: {
    flex: 1,
    backgroundColor: IMMERSIVE_TOKENS.stage,
  },
});
