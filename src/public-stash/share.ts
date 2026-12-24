import { Platform, Share } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { shareWebLink } from './shareWebLink';
import { publicStashUrl } from '@/src/services/publicStashApi';
export async function sharePublicLink(url: string, title: string) {
  if (Platform.OS === 'web') {
    const outcome = await shareWebLink(url, title, navigator.share?.bind(navigator), (value) =>
      navigator.clipboard.writeText(value),
    );
    if (outcome === 'manual') throw Error('Copy the address from your browser.');
    return outcome;
  }
  const result = await Share.share(
    Platform.OS === 'ios' ? { message: title, url, title } : { message: title + '\n' + url, title },
  );
  return result.action === Share.sharedAction ? 'shared' : 'cancelled';
}

export async function sharePublicStash(id: string) {
  try {
    if ((await sharePublicLink(publicStashUrl(id), 'Public Stash on Mystash')) === 'copied')
      Alert.alert('Public Stash', 'Link copied.');
  } catch (error) {
    if (!(error instanceof Error && error.name === 'AbortError'))
      Alert.alert('Public Stash', 'Couldn’t share the link. Please try again.');
  }
}
