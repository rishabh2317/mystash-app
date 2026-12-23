import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeMode } from '@/contexts/ThemeContext';
import { raisedCardChrome, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { Text } from '@/components/ui/Text';
import { ProductPhoto } from '@/components/commerce/ProductPhoto';

export function ProductSourceCard({
  title,
  label,
  thumbnail,
  onPress,
  photo = false,
}: {
  title: string;
  label: string;
  thumbnail?: string | null;
  onPress?: () => void;
  photo?: boolean;
}) {
  const { tokens: t } = useThemeMode();
  const accent = PRIMARY_ACTION_COLORS[t.mode];
  return (
    <Pressable
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      style={({ pressed }) => [
        raisedCardChrome(t),
        {
          padding: t.space.sm,
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.space.sm,
          opacity: pressed ? t.motion.pressOpacity : 1,
        },
      ]}
    >
      <View
        style={{
          width: 54,
          height: 54,
          borderRadius: t.radius.md,
          overflow: 'hidden',
          backgroundColor: accent.tint,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ProductPhoto
          uri={thumbnail ?? null}
          identity={thumbnail ?? label}
          contentFit="cover"
          style={{ width: 54, height: 54 }}
          fallback={
            <Ionicons name={photo ? 'image-outline' : 'play-circle-outline'} size={ICON.navigation} color={accent.ink} />
          }
        />
      </View>
      <View style={{ flex: 1, gap: t.space.xxs }}>
        <Text style={[typeStyle(t, 'caption'), { color: accent.ink }]}>Found in · {label}</Text>
        <Text style={typeStyle(t, 'tileTitle')} numberOfLines={2}>
          {title}
        </Text>
      </View>
      {onPress && <Ionicons name="chevron-forward" size={ICON.chevron} color={t.color.textMuted} />}
    </Pressable>
  );
}
