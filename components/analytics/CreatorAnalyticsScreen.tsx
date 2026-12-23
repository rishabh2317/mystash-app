import { readFailure } from '@/src/ui/apiFailure';
import { responsiveLayout } from '@/src/theme/responsive';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { CreatorPanel, CreatorThumbnail } from '@/components/creator/CreatorPanel';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { BUTTON, ICON } from '@/src/theme/controls';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { CreatorMetric, CreatorRange, CreatorReport } from '@/backend/src/analytics/creatorReport';
import { TopBar } from '@/components/chrome/TopBar';
import { CreatorDateRangePicker } from '@/components/analytics/CreatorDateRangePicker';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { getCreatorReport } from '@/src/services/creatorReportApi';
import { EngagementApiError, getMyCreatorAnalytics, type CreatorAnalyticsSummary } from '@/src/services/engagementApi';
import { FIND_HEADER, PRIMARY_ACTION_COLORS, raisedCardChrome } from '@/src/theme/tokens';
import { TactileFilterChip } from '@/components/ui/TactileFilterChip';
import { typeStyle } from '@/src/theme/typography';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import { METRIC_LABELS, reportCount, trendGeometry, utcDateLabel } from '@/src/ui/creatorReport';
import { type CreatorDateRange, creatorRangeDays } from '@/src/ui/creatorDateRange';

type Loaded = { key: string; report?: CreatorReport; error?: string; forbidden?: boolean };
const RANGES: CreatorRange[] = [7, 30, 90];
const HEADLINES = [
  ['collection_opens', 'albums-outline'], ['saves_added', 'bookmark-outline'],
  ['merchant_requests', 'bag-handle-outline'], ['followers_added', 'person-add-outline'],
] as const;
const TREND_LABELS = { collection_opens: 'Opens', collection_impressions: 'Impressions', merchant_requests: 'Link requests' } as const;
const AUDIENCE = [
  ['followers_added', 'followers_removed', 'profile_opens'],
  ['saves_added', 'saves_removed', 'collection_shares', 'likes_added', 'likes_removed'],
  ['collection_impressions', 'product_impressions'],
] as const;
const TRENDS = ['collection_opens', 'collection_impressions', 'merchant_requests'] as const;

export default function CreatorAnalyticsScreen() {
  const { tokens } = useThemeMode();
  const focused = useIsFocused();
  const { space, color } = tokens;
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const insets = useSafeAreaInsets();
  const { user, loading } = useAuth();
  const ownerId = user?.id;
  const router = useRouter();
  const { textWidth, compact } = responsiveLayout(useWindowDimensions());
  const [range, setRange] = useState<CreatorRange | CreatorDateRange>(7);
  const [custom, setCustom] = useState<CreatorDateRange | null>(null);
  const [choosingDates, setChoosingDates] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [metric, setMetric] = useState<CreatorMetric>('collection_opens');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [currentTotals, setCurrentTotals] = useState<{ owner: string; revision: number; value: CreatorAnalyticsSummary | null; error?: string } | null>(null);
  const [totalsRetry, setTotalsRetry] = useState(0);
  const totalsRevision = refresh + totalsRetry;
  const days = typeof range === 'number' ? range : creatorRangeDays(range);
  const scope = `${ownerId ?? ''}:${typeof range === 'number' ? range : `${range.start}:${range.end}`}`;
  const key = `${scope}:${refresh}`;
  const result = loaded?.key === key ? loaded : null;
  const report = !loading && loaded?.key.startsWith(scope + ':') ? loaded.report : undefined;
  const pending = loading || (!!ownerId && !result);
  const totals = currentTotals?.owner === ownerId && currentTotals?.revision === totalsRevision ? currentTotals.value : null;
  const twoColumns = textWidth >= 332;
  const card = [raisedCardChrome(tokens), { padding: space.roomyCardPadding, gap: space.sm }];
  const rangeFace = { alignItems: 'center', justifyContent: 'center', padding: space.xs } as const;

  useEffect(() => {
    if (loading || !ownerId) return;
    let cancelled = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    getCreatorReport(range, controller.signal)
      .then(next => { if (!cancelled) setLoaded({ key, report: next }); })
      .catch((error: unknown) => {
        const failure = readFailure(error, 'Analytics unavailable right now. Please try again.');
        if (!cancelled) setLoaded(previous => ({ key,
          report: failure.retain && previous?.key.startsWith(scope + ':') ? previous.report : undefined,
          forbidden: error instanceof EngagementApiError && [401, 403].includes(error.statusCode),
          error: error instanceof EngagementApiError && error.statusCode === 403
            ? 'Analytics are available after you start creating.'
            : failure.message,
        }));
      }).finally(() => clearTimeout(timeout));
    return () => { cancelled = true; controller.abort(); clearTimeout(timeout); };
  }, [key, loading, range, ownerId, scope]);

  useEffect(() => {
    if (loading || !ownerId) return;
    let cancelled = false;
    const controller = new AbortController();
    getMyCreatorAnalytics(controller.signal).then(value => {
      if (!cancelled) setCurrentTotals({ owner: ownerId, revision: totalsRevision, value });
    }).catch(error => {
      if (cancelled) return;
      const failure = readFailure(error, 'Couldn’t refresh current totals.');
      setCurrentTotals(previous => ({owner: ownerId, revision: totalsRevision, error: failure.message,
        value: failure.retain && previous?.owner === ownerId ? previous.value : null}));
    });
    return () => { cancelled = true; controller.abort(); };
  }, [loading, ownerId, totalsRevision]);

  const geometry = useMemo(() => trendGeometry(report?.series.map(d => d.values[metric]) ?? []), [report, metric]);
  const hasTrend = geometry.points.some(Boolean);
  const refreshReport = () => setRefresh(n => n + 1);
  const signed = (n: number) => `${n > 0 ? '+' : ''}${reportCount(n)}`;
  const rangeEnd = report ? new Date(Date.parse(`${report.current.end}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : '';

  return (
    <View style={{ flex: 1, backgroundColor: tokens.color.canvas }}>
      {focused && <StatusBar style={tokens.mode === 'titanium' ? 'dark' : 'light'} />}
      <TopBar mode="page" title="Analytics" showBack />
      <ScrollView showsVerticalScrollIndicator={false}
        refreshControl={user ? <RefreshControl refreshing={pending && !!report} onRefresh={refreshReport} tintColor={tokens.color.primary} /> : undefined}
        contentContainerStyle={{ padding: tokens.space.screenGutter, paddingTop: tokens.space.sm, paddingBottom: tokens.space.xxl + insets.bottom, gap: tokens.space.sectionGap }}>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.xs }}>
          {RANGES.map(preset => (
            <TactileFilterChip key={preset} faceTint={range === preset ? accent.tint : undefined} selected={range === preset} accessibilityRole="tab" accessibilityLabel={`Last ${preset} days`}
              accessibilityState={{ selected: range === preset }} onPress={() => setRange(preset)}
              containerStyle={{ flexGrow: 1, flexBasis: compact ? '44%' : '21%' }} contentStyle={rangeFace}>
              <Text style={[typeStyle(tokens, 'tileTitle'), { color: range === preset ? accent.ink : color.text }]}>{preset} days</Text>
            </TactileFilterChip>
          ))}
          <TactileFilterChip faceTint={typeof range !== 'number' ? accent.tint : undefined} selected={typeof range !== 'number'} accessibilityRole="tab" accessibilityLabel="Custom date range" accessibilityState={{ selected: typeof range !== 'number' }}
            onPress={() => setChoosingDates(true)}
            containerStyle={{ flexGrow: 1, flexBasis: compact ? '44%' : '21%' }} contentStyle={rangeFace}>
            <Text style={[typeStyle(tokens, 'tileTitle'), { color: typeof range !== 'number' ? accent.ink : color.text }]}>Custom</Text>
          </TactileFilterChip>
        </View>
        {typeof range !== 'number' ? <Text style={typeStyle(tokens, 'tileMeta')}>Custom: {utcDateLabel(range.start)} – {utcDateLabel(range.end)}</Text> : null}
        {!user && !loading ? <View style={card}><Text style={typeStyle(tokens, 'bodyMuted')}>Sign in to view analytics.</Text></View>
          : pending && !report ? <View accessibilityLabel="Loading creator analytics" accessibilityState={{ busy: true }} style={{ gap: tokens.space.md }}>
            <SkeletonBlock radius={tokens.radius.feature} height={twoColumns ? 240 : 380} /><SkeletonBlock height={48} /><SkeletonBlock height={232} />
          </View>
            : result?.error && !report ? <FailureState error={result.error} title={result.forbidden ? 'Creator access required' : undefined} variant="inline" onRetry={result.forbidden ? undefined : refreshReport} />
            : report ? <>
                {result?.error && <FailureState variant="inline" error={result.error} onRetry={refreshReport} />}
                <CreatorPanel>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs }}>
                    <Text accessibilityRole="header" style={[typeStyle(tokens, 'sectionTitle'), { color: FIND_HEADER.text }]}>Overview</Text>
                    <Text style={[typeStyle(tokens, 'tileMeta'), { color: FIND_HEADER.muted }]}>
                      {utcDateLabel(report.current.start)} – {utcDateLabel(rangeEnd)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    {HEADLINES.map(([name, icon]) => {
                      const change = report.changes[name];
                      return (
                        <View key={name} style={{ flexBasis: twoColumns ? '46%' : '100%', flexGrow: 1,
                          backgroundColor: FIND_HEADER.glass, justifyContent: 'space-between', padding: space.sm, borderRadius: tokens.radius.md, gap: space.xxs }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xxs }}>
                            <Ionicons name={icon} color={FIND_HEADER.accent} size={ICON.compact} />
                            <Text style={[typeStyle(tokens, 'tileMeta'), { flex: 1, color: FIND_HEADER.muted }]}>{METRIC_LABELS[name]}</Text>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
                            <Text style={[typeStyle(tokens, 'featuredTitle'), { color: FIND_HEADER.text, flexShrink: 1 }]}>
                              {reportCount(report.current.values[name])}
                            </Text>
                            {change !== null &&
                              <Text style={[typeStyle(tokens, 'tileTitle'), { color: change > 0 ? FIND_HEADER.unread : FIND_HEADER.text }]}>
                                {signed(change)}%
                              </Text>}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                  {HEADLINES.some(([name]) => report.changes[name] !== null) &&
                    <Text style={[typeStyle(tokens, 'tileMeta'), { color: FIND_HEADER.muted }]}>Compared with the previous {days} {days === 1 ? 'day' : 'days'}</Text>}
                </CreatorPanel>
                <View style={{ gap: space.metadataGap }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs }}>
                    <Ionicons name="information-circle-outline" size={ICON.inline}
                      color={report.stale || report.current.coveredDays < days ? color.warning : accent.ink} />
                    <Text style={typeStyle(tokens, 'tileTitle')}>{report.stale ? 'Updates delayed' : report.current.coveredDays < days ? 'Limited data' : 'Recorded activity'}</Text>
                    <Text style={typeStyle(tokens, 'tileMeta')}>{report.refreshedAt ? `Updated ${new Date(report.refreshedAt).toLocaleString()}` : 'New activity will appear here'}</Text>
                  </View>
                  <Text style={typeStyle(tokens, 'tileMeta')}>Counts include people who allowed activity measurement. A dash means data is unavailable.</Text>
                  {report.provisional && <Text style={typeStyle(tokens, 'tileMeta')}>Recent counts are provisional and may change as activity arrives.</Text>}
                </View>
                <View style={card}>
                  <SectionHeader title="Activity over time" />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xxs }}>
                    {TRENDS.map(name => (
                      <Pressable key={name} accessibilityRole="button" accessibilityLabel={METRIC_LABELS[name]}
                        accessibilityState={{ selected: metric === name }} onPress={() => setMetric(name)}
                        style={({ pressed }) => ({ minHeight: BUTTON.touchTarget, flexGrow: 1, justifyContent: 'center',
                          paddingHorizontal: space.xs, opacity: pressed ? tokens.motion.pressOpacity : 1,
                          borderRadius: tokens.radius.compact, backgroundColor: metric === name ? accent.tint : color.surfaceSubtle })}>
                        <Text style={[typeStyle(tokens, 'tileMeta'), { textAlign: 'center', color: metric === name ? accent.ink : color.text }]}>
                          {TREND_LABELS[name]}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.statRow}>
                    <Text style={[typeStyle(tokens, 'caption'), { flex: 1 }]}>{METRIC_LABELS[metric]}</Text>
                    <Text style={typeStyle(tokens, 'sectionTitle')}>{reportCount(report.current.values[metric])}</Text>
                  </View>
                  <View accessible accessibilityRole="image" accessibilityLabel={`${METRIC_LABELS[metric]}. ${report.series.map(d => `${utcDateLabel(d.day)}: ${d.values[metric] === null ? 'unknown' : d.values[metric]}${d.covered ? '' : ', partial coverage'}`).join('; ')}`}>
                    {hasTrend ? <>
                    <Text style={typeStyle(tokens, 'tileMeta')}>{geometry.max.toLocaleString()}</Text>
                    <Svg width="100%" height={128} preserveAspectRatio="none" viewBox="0 0 320 112" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      {[8, 56].map(y => <Line key={y} x1={8} y1={y} x2={312} y2={y} stroke={color.divider} strokeDasharray="4 4" />)}
                      <Line x1={8} y1={104} x2={312} y2={104} stroke={tokens.color.divider} strokeWidth={1} />
                      {geometry.paths.map((d, i) => <Path key={i} d={d} stroke={tokens.color.primary} fill="none" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />)}
                      {geometry.points.map((p, i) => p && <Circle key={i} cx={p.x} cy={p.y} r={days > 30 ? 1.5 : 3} fill={tokens.color.primary} />)}
                    </Svg>
                    </> : <EmptyState compact icon="stats-chart-outline" title="No measurements for this period" />}
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                    <Text style={typeStyle(tokens, 'tileMeta')}>{hasTrend ? '0 · ' : ''}{utcDateLabel(report.current.start)}</Text>
                    <Text style={typeStyle(tokens, 'tileMeta')}>{utcDateLabel(rangeEnd)}</Text>
                  </View>
                </View>
                <View style={card}>
                  <SectionHeader title="Audience & engagement" />
                  {AUDIENCE.map((group, index) => (
                    <View key={group[0]} style={[{ gap: space.xs }, index > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.divider, paddingTop: space.sm,
                    }]}>
                      {group.map(name => (
                        <View key={name} style={styles.statRow}>
                          <Text style={[typeStyle(tokens, 'bodyMuted'), { flex: 1 }]}>{METRIC_LABELS[name]}</Text>
                          <Text style={typeStyle(tokens, 'tileTitle')}>{reportCount(report.current.values[name])}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
                <View style={{ gap: tokens.space.sm }}>
                  <SectionHeader title="Top collections" />
                  {report.topCollections.length ? report.topCollections.map((c, index) => <Pressable key={c.id} accessibilityRole="button"
                    onPress={() => router.push(collectionTilePressPath(c.id,{collections:report.topCollections.map(item=>({collectionId:item.id,heroThumbnailUrl:item.thumbnail_url}))}))} style={[...card, styles.contentRow, { padding: space.cardPadding, gap: space.xs }]}>
                    <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.ink }]}>{index + 1}</Text>
                    <CreatorThumbnail uri={c.thumbnail_url} />
                    <View style={{ flex: 1, minWidth: 0, gap: space.metadataGap }}><Text style={typeStyle(tokens, 'tileTitle')} numberOfLines={2}>{c.title?.trim() || 'Collection'}</Text>
                      <Text style={typeStyle(tokens, 'tileMeta')}>{reportCount(c.opens)} opens · {reportCount(c.saves)} saves · {reportCount(c.requests)} shopping link requests</Text></View>
                    <Ionicons name="chevron-forward" size={ICON.chevron} color={color.textMuted} />
                  </Pressable>) : <EmptyState compact title="No collection activity in this range" />}
                </View>
                <View style={{ gap: tokens.space.sm }}>
                  <SectionHeader title="Top products" />
                  <Text style={typeStyle(tokens, 'tileMeta')}>Shopping link requests measure attempts to open a merchant page. They are not confirmed purchases.</Text>
                  {report.topProducts.length ? report.topProducts.map((p, index) => <View key={`${p.namespace}:${p.id}`} style={[...card, styles.contentRow, { padding: space.cardPadding, gap: space.xs }]}>
                    <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.ink }]}>{index + 1}</Text>
                    <CreatorThumbnail uri={p.thumbnail_url} product />
                    <View style={{ flex: 1, minWidth: 0, gap: space.metadataGap }}><Text style={typeStyle(tokens, 'tileTitle')} numberOfLines={2}>{p.title}</Text>
                      <Text style={typeStyle(tokens, 'tileMeta')}>{reportCount(p.impressions)} impressions · {reportCount(p.requests)} shopping link requests</Text></View>
                  </View>) : <EmptyState compact icon="bag-handle-outline" title="No product activity in this range" />}
                </View>
                <View style={card}>
                  <SectionHeader title="Current totals" />
                  <View style={styles.statRow}><Text style={[typeStyle(tokens, 'bodyMuted'), { flex: 1 }]}>Followers</Text><Text style={typeStyle(tokens, 'tileTitle')}>{reportCount(totals?.totals.followers ?? null)}</Text></View>
                  <View style={styles.statRow}><Text style={[typeStyle(tokens, 'bodyMuted'), { flex: 1 }]}>Collection saves</Text><Text style={typeStyle(tokens, 'tileTitle')}>{reportCount(totals?.totals.saves ?? null)}</Text></View>
                  {(!currentTotals || currentTotals.owner !== ownerId || currentTotals.revision !== totalsRevision) && <Text style={typeStyle(tokens, 'tileMeta')}>Loading current totals…</Text>}
                  {currentTotals && currentTotals.owner === ownerId && currentTotals.revision === totalsRevision && currentTotals.error &&
                    <FailureState variant="inline" error={currentTotals.error} title="Current totals unavailable"
                      actionLabel="Retry totals" onRetry={() => setTotalsRetry(n => n + 1)} />}
                </View>
              </> : null}
      </ScrollView>
      <CreatorDateRangePicker visible={choosingDates} value={custom} onCancel={() => setChoosingDates(false)}
        onApply={next => { setCustom(next); setRange(next); setChoosingDates(false); }} />
    </View>
  );
}
const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap' },
  contentRow: { flexDirection: 'row', alignItems: 'center' },
});
