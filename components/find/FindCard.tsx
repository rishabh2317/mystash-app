import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { merchantProviders } from '@/src/ui/merchantProviders';
import { MerchantBadgeStack } from '@/components/commerce/MerchantBadges';
import { FindImage } from './FindImage';
import {PrivateFindImage} from './PrivateFindImage';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { FindItem } from '@/src/services/findClient';
import { findResultLabel, findSourceLabel, findStatus } from '@/src/ui/find';
import { shareActivityRelativeTime } from '@/src/ui/shareActivity';
export function FindCard({ item, featured = false, onPress }: { item: FindItem; featured?: boolean; onPress: () => void }) {
  const { tokens } = useThemeMode(), status = findStatus(item);
  const icon = item.sourceType === 'image'?'image-outline':item.sourceType === 'youtube' ? 'logo-youtube' : item.sourceType === 'instagram' ? 'film-outline' : 'link-outline';
  const providers = merchantProviders(featured ? [] : item.merchantProviders ?? []);
  const providerLabel = providers.length ? `. Providers: ${providers.map(provider => provider.domain).join(', ')}` : '';
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${item.title || findSourceLabel(item.sourceType)}. ${status.label}. ${findResultLabel(item)}${providerLabel}`}
    style={({ pressed }) => [{ ...outlineCardChrome(tokens), borderWidth: tokens.stroke.thin, borderRadius: tokens.radius.lg, opacity: pressed ? tokens.motion.pressOpacity : 1 }, featured ? { flexGrow: 1 } : [styles.row,{padding:tokens.space.xs}]]}>
    <View style={[{ backgroundColor: tokens.color.surfaceSubtle, alignItems: 'center', justifyContent: 'center',overflow:'hidden',borderRadius:tokens.radius.sm }, featured ? styles.hero : styles.thumb]}>
      {item.sourceType==='image'?<PrivateFindImage id={item.id} style={StyleSheet.absoluteFill}/>:<FindImage url={item.thumbnailUrl} cacheKey={item.id} placeholder={icon} style={StyleSheet.absoluteFill} />}
      {featured ? <View style={[styles.source, { left: tokens.space.xs, top: tokens.space.xs, padding: tokens.space.xxs, backgroundColor: tokens.color.canvasSoft, borderRadius: tokens.radius.sm }]}><Ionicons name={icon} size={ICON.inline} color={tokens.color.text} /></View> : null}
    </View>
    <View style={{ flex: 1, minWidth: 0, padding: tokens.space.xs, gap: tokens.space.xxs }}>
      <Text style={typeStyle(tokens, 'cardTitle')} numberOfLines={featured ? 2 : 1} ellipsizeMode="tail">{item.title?.replace(/\s+/g, ' ').trim() || `From ${item.sourceType==='image'?'your image':item.sourceType === 'instagram' ? 'a Reel' : item.sourceType === 'youtube' ? 'a Short' : 'a link'}`}</Text>
      <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={2}>{findResultLabel(item)}</Text>
      <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>{status.label} · {shareActivityRelativeTime(item.createdAt)}</Text>
      {providers.length > 0 && <MerchantBadgeStack providers={providers}/>}
    </View>
    {!featured ? <Ionicons name="chevron-forward-outline" size={ICON.chevron} color={tokens.color.textMuted} style={{ marginRight: tokens.space.sm }} /> : null}
  </Pressable>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', minHeight: 80 }, thumb: { width: 64, height: 64 }, hero: { width: '100%', aspectRatio: 1.35 }, source: { position: 'absolute' } });
