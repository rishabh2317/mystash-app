import { METRICS } from '@/src/theme/tokens';
import { EmptyState } from '@/components/status/EmptyState';
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useThemeTokens } from '@/src/theme/useThemeTokens';
import type { StatusKind } from '@/src/ui/contracts';
import { FailureState } from './FailureState';

type Props = {
  kind: StatusKind;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** When true, fill available space and center content. */
  fill?: boolean;
};

/**
 * Shared status surface (UX-B STATUS_OWNERSHIP / UX-CREATE-B.8).
 * Prefer this over ad-hoc spinners and Alert-only error UX.
 */
export function StatusBlock({
  kind,
  title,
  message,
  actionLabel,
  onAction,
  fill,
}: Props) {
  const tokens = useThemeTokens();
  if (kind === 'empty') return <EmptyState fill={fill} title={title || message} body={title ? message : undefined} action={actionLabel} onAction={onAction} />;
  if (kind === 'error') return <FailureState title={title} message={message} onRetry={onAction} actionLabel={actionLabel} fill={fill} />;
  const accent =
    kind === 'success'
        ? tokens.color.success
        : tokens.color.accent;

  return (
    <View
      style={[styles.wrap, fill ? styles.fill : null, { gap: tokens.space.sm }]}
    >
      {kind === 'loading' ? <ActivityIndicator size="large" color={accent} /> : null}
      {title ? (
        <Text
          style={{
            color: tokens.color.text,
            fontSize: tokens.fontSize.title,
            fontWeight: tokens.fontWeight.extraBold,
            textAlign: 'center',
          }}
        >
          {title}
        </Text>
      ) : null}
      <Text
        style={{
          color: tokens.color.textMuted,
          fontSize: tokens.fontSize.bodyStrong,
          lineHeight: METRICS.lineHeight.supporting,
          textAlign: 'center',
        }}
      >
        {message}
      </Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          accessibilityRole="button"
          style={[
            styles.action,
            {
              backgroundColor: tokens.color.accent,
              borderRadius: tokens.radius.md,
              paddingHorizontal: tokens.space.md,
              paddingVertical: tokens.space.sm,
            },
          ]}
        >
          <Text
            style={{
              color: tokens.color.textOnAccent,
              fontWeight: tokens.fontWeight.bold,
            }}
          >
            {actionLabel}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    paddingHorizontal: METRICS.space.lg,
  },
  fill: {
    flex: 1,
    justifyContent: 'center',
  },
  action: {
    marginTop: METRICS.space.xs,
  },
});
