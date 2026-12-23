import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { BUTTON } from '@/src/theme/controls';
import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Text } from '@/components/ui/Text';

/**
 * Web popup target so `maybeCompleteAuthSession` can match the return URL.
 * Native builds should not land here: `app/+native-intent.ts` keeps the
 * `mystash://connected-accounts/callback` hop out of the router. If a native
 * navigation still reaches this screen, leave immediately for Settings.
 */
export default function ConnectedAccountCallbackScreen() {
  const router = useRouter();
  const t = useThemeTokens();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    router.replace('/settings');
  }, [router]);

  return (
    <View style={{ flex: 1, backgroundColor: t.color.canvas, alignItems: 'center',
      justifyContent: 'center', padding: t.space.lg, gap: t.space.sm }}>
      <Text style={typeStyle(t, 'sectionTitle')}>YouTube linking finished</Text>
      <Text style={[typeStyle(t, 'bodyMuted'), { textAlign: 'center' }]}>You can return to Mystash.</Text>
      <Pressable onPress={() => router.replace('/settings')} accessibilityRole="button" style={{marginTop: t.space.xs, paddingHorizontal: t.space.md, minHeight: BUTTON.primary, justifyContent: 'center'}}>
        <Text style={typeStyle(t, 'link')}>Back to Settings</Text>
      </Pressable>
    </View>
  );
}
