import { METRICS } from '@/src/theme/tokens';
import { useRouter } from 'expo-router';
import { profileAccess } from '@/src/ui/profileAccess';
import { EmptyState } from '@/components/status/EmptyState';
import { apiFailureMessage } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { TopBar } from '@/components/chrome/TopBar';
import { TextBlockSkeleton } from '@/components/status/TextBlockSkeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { ensureMe } from '@/src/services/userApi';
import { formatEngagementCount } from '@/src/ui/formatEngagementCount';
import { PERSONAL_PROFILE_COPY } from '@/src/ui/personalProfile';

export default function PersonalFollowersScreen() {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const { user } = useAuth();
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryVersion,setRetryVersion]=useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setLoading(true);setError(null);
    let cancelled = false;
    void ensureMe()
      .then((me) => {
        if (cancelled) return;
        if (!profileAccess(me.creatorStatus).creator || me.userId !== user.id) {
          router.replace('/(tabs)/profile');
          return;
        }
        setCount(me.followersCount);
      })
      .catch((e) => {
        if (!cancelled) setError(apiFailureMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user,retryVersion,router]);

  return (
    <View style={[styles.screen, { backgroundColor: tokens.color.canvas }]}>
      <TopBar mode="page" title={PERSONAL_PROFILE_COPY.followersLabel} showBack showBag={false} />
      <View style={styles.body}>
        {loading ? (
          <TextBlockSkeleton />
        ) : error ? (
          <FailureState error={error} onRetry={()=>setRetryVersion(n=>n+1)} />
        ) : count === 0 ? (
          <EmptyState icon="people-outline" title={PERSONAL_PROFILE_COPY.emptyFollowers} />
        ) : (
          <Text style={{ color: tokens.color.textMuted, textAlign: 'center', lineHeight: METRICS.lineHeight.body }}>
            {`${formatEngagementCount(count ?? 0)} ${count === 1 ? 'follower' : 'followers'}.\n${PERSONAL_PROFILE_COPY.followersUnavailable}`}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: METRICS.space.emptyInset,
  },
});
