import { useRouter, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import type { Video } from '@/src/mocks/videos';
import { supabase } from './supabase';
import { useCollectionEngagement, useEngagementSnapshot } from './collectionEngagement';

export function useReelLikeEngagement(video: Video | undefined, surface = 'home_reel') {
  const router = useRouter();
  const {likes} = useCollectionEngagement();
  const key = video?.id?.trim() ?? '';
  const collection = video?.collection_id;
  const synthetic = key.startsWith('reel-session:');
  const [resolved, setResolved] = useState<{key: string; id: string}>();
  // Collection sessions use a presentation key. Only a real videos.id can be liked.
  useFocusEffect(useCallback(() => {
    if (!synthetic || !collection || key !== 'reel-session:' + collection) return;
    let cancelled = false;
    const lookup = async () => {
      const {data, error} = await supabase.from('videos').select('id').eq('collection_id', collection).maybeSingle();
      if (!cancelled && !error) setResolved({key, id: data?.id ?? ''});
    };
    void lookup().catch(() => { /* Retry on refocus. Save and playback remain available. */ });
    return () => { cancelled = true; };
  }, [key, collection, synthetic]));
  const reelId = synthetic ? (resolved?.key === key ? resolved.id : '') : key;
  const state = useEngagementSnapshot(likes, reelId);
  const onLikePress = useCallback(async () => {
    if (!reelId) return;
    if (!likes.owner) {
      Alert.alert('Like Reel', 'Sign in to like Reels.');
      router.push('/(tabs)/profile');
      return;
    }
    return likes.set(reelId, !likes.snapshot(reelId).active, surface);
  }, [likes, reelId, router, surface]);
  return {reelId, liked: !!state.active, likeCount: state.count ?? 0, likePending: state.pending, onLikePress};
}
