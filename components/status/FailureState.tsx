import { CHROME } from '@/src/theme/palettes';
import { ICON } from '@/src/theme/controls';
import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { CompactActionButton } from '@/components/ui/CompactActionButton';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { apiFailure } from '@/src/ui/apiFailure';

type Props = {
  error?: unknown;
  title?: string;
  message?: string;
  onRetry?: () => void;
  actionLabel?: string;
  pending?: boolean;
  variant?: 'page' | 'inline' | 'immersive';
  fill?: boolean;
};

/** One calm, accessible failure surface. Inline errors never replace loaded content. */
export function FailureState({ error, title, message, onRetry, actionLabel = 'Try again', pending = false, variant = 'page', fill }: Props) {
  const tokens = useThemeTokens(), failure = apiFailure(error ?? message);
  const inline = variant === 'inline', immersive = variant === 'immersive';
  const known = failure.kind !== 'unknown';
  const standardTitle = ['connection', 'timeout', 'service', 'rateLimit'].includes(failure.kind);
  const text = immersive ? tokens.immersive.text : tokens.color.text;
  const muted = immersive ? tokens.immersive.textMuted : tokens.color.textMuted;
  const notice = CHROME[tokens.mode].notice;
  const icon = failure.kind === 'connection' ? 'cloud-offline-outline' : failure.kind === 'session' || failure.kind === 'permission' ? 'lock-closed-outline' : failure.kind === 'timeout' || failure.kind === 'rateLimit' ? 'time-outline' : 'alert-circle-outline';
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{
      ...(fill ? { flex: 1, justifyContent: 'center' } : {}),
      padding: inline ? tokens.space.sm : tokens.space.lg,
      ...(inline ? { borderWidth: tokens.stroke.thin, borderColor: notice.edge, borderRadius: tokens.radius.lg, backgroundColor: notice.surface } : {}),
    }}>
      <View style={{ flexDirection: inline ? 'row' : 'column', alignItems: inline ? 'flex-start' : 'center',
        gap: tokens.space.xs, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{
          padding: tokens.space.xxs, borderRadius: tokens.radius.pill, backgroundColor: immersive ? tokens.immersive.control : notice.badge,
        }}>
          <Ionicons name={icon} size={inline ? ICON.inline : ICON.navigation} color={immersive ? muted : tokens.color.warning} />
        </View>
        <View style={{ flex: inline ? 1 : undefined, width: inline ? undefined : '100%', minWidth: 0,
          alignItems: inline ? 'flex-start' : 'center', gap: tokens.space.xxs }}>
          <Text accessibilityRole="header" style={[typeStyle(tokens, 'tileTitle'), { color: text, textAlign: inline ? 'left' : 'center' }]}>
            {standardTitle ? failure.title : title ?? failure.title}
          </Text>
          <Text style={[typeStyle(tokens, 'caption'), { color: muted, textAlign: inline ? 'left' : 'center' }]}>
            {known || !message ? failure.message : apiFailure(message).message}
          </Text>
          {onRetry && <View style={{ maxWidth: '100%' }}><CompactActionButton roomy label={actionLabel} onPress={onRetry} pending={pending} /></View>}
        </View>
      </View>
    </View>
  );
}
