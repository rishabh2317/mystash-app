import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';

import { SettingsRow } from '@/components/settings/SettingsRow';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/src/services/supabase';
import { useThemeTokens } from '@/src/theme/useThemeTokens';

type Account = { id: string; username: string };

export default function BlockedAccounts() {
  const { user } = useAuth();
  const router = useRouter();
  const tokens = useThemeTokens();
  const [items, setItems] = useState<Account[] | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    setItems(null);
    setError(false);
    if (user) {
      async function load() {
        const rows: Account[] = [];
        for (;;) {
          const { data, error } = await supabase.rpc('my_blocked_accounts', { p_after: rows.at(-1)?.id ?? null });
          if (!active) return;
          if (error) throw error;
          const page: Account[] = data ?? [];
          rows.push(...page);
          if (page.length < 100) break;
        }
        setItems(rows);
      }
      void load().catch(() => { if (active) setError(true); });
    }
    return () => { active = false; };
  }, [user?.id, refresh]));
  return <View style={{ flex: 1, paddingHorizontal: tokens.space.md, backgroundColor: tokens.color.canvas }}>
    {!user ? <EmptyState title="Sign in to see blocked accounts" /> :
      error ? <FailureState title="Couldn’t load blocked accounts" onRetry={() => setRefresh(n => n + 1)} /> :
      !items ? <ActivityIndicator accessibilityLabel="Loading blocked accounts" /> :
      <FlatList data={items} keyExtractor={item => item.id}
        ListEmptyComponent={<EmptyState icon="hand-left-outline" title="No blocked accounts" />}
        renderItem={({ item }) => <SettingsRow variant="navigation" title={`@${item.username}`} icon="person-outline"
          onPress={() => router.push(`/creator/${encodeURIComponent(item.username)}`)} />} />}
  </View>;
}
