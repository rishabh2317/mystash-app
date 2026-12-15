import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/contexts/AuthContext';
import {
  completeCreatorOnboarding,
  ensureMe,
  startCreatorOnboarding,
  updateMyProfile,
  type UserSettingsViewModel,
} from '@/src/services/userApi';
import {
  connectProviderWithBrowser,
  disconnectConnectedAccount,
  listConnectedAccounts,
  reauthProviderWithBrowser,
  type ConnectedAccountsSnapshot,
} from '@/src/services/connectedAccountsApi';
import { pickAndNormalizeAvatar, uploadNormalizedAvatar } from '@/src/services/profilePhotoUpload';
import { pickProviderAccount } from '@/src/ui/connectedAccounts';
import { createOnboardingDisplayName } from '@/src/ui/createCopy';
import { creatorProfilePatch, readCreatorDraft, type CreatorDraft } from '@/src/ui/creatorOnboarding';

type Step = 'welcome' | 'profile' | 'ready';
// Serialize edits, explicit saves and cleanup, including across a quick close/reopen.
let writes: Promise<void> = Promise.resolve();
function queue(write: () => Promise<void>) {
  const result = writes.then(write);
  writes = result.catch(() => {});
  return result;
}

export function useCreatorOnboarding(onAlreadyActive: () => void) {
  const { user } = useAuth();
  const owner = user?.id;
  const key = 'mystash.creator-setup.v1.' + owner;
  const activeOwner = useRef(owner);
  activeOwner.current = owner;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = useCallback(
    () => mounted.current && !!owner && activeOwner.current === owner,
    [owner],
  );
  const redirect = useRef(onAlreadyActive);
  redirect.current = onAlreadyActive;
  const [me, setMe] = useState<UserSettingsViewModel | null>(null);
  const [draft, setDraft] = useState<CreatorDraft>({ name: '', bio: '', photo: '' });
  const latest = useRef(draft);
  const [step, setStep] = useState<Step>('welcome');
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<'photo' | 'other' | null>(null);
  const busy = operation !== null;
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState<ConnectedAccountsSnapshot | null>(null);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    async function hydrate() {
      const profile = await ensureMe();
      if (!live || !current()) return;
      if (profile.userId !== owner) throw new Error('Your account changed. Reopen creator setup.');
      setMe(profile);
      if (profile.creatorStatus === 'ACTIVE') {
        redirect.current();
        return;
      }
      await writes;
      const saved = readCreatorDraft(await AsyncStorage.getItem(key));
      if (!live || !current()) return;
      const initial = saved ?? {
        name:
          createOnboardingDisplayName({
            displayName: profile.displayName,
            username: profile.username,
            fullName: user?.user_metadata?.full_name,
          }) || profile.username,
        bio: profile.bio ?? '',
        photo: profile.avatarUrl ?? '',
      };
      latest.current = initial;
      setDraft(initial);
      const resume = !!saved || profile.creatorStatus === 'ONBOARDING';
      setStarted(resume);
      setStep(resume ? 'profile' : 'welcome');
      void listConnectedAccounts()
        .then((value) => {
          if (live && current()) setConnected(value);
        })
        .catch(() => {});
    }
    void hydrate()
      .catch((e) => {
        if (live) {
          setMe(null);
          setError(e.message || 'Could not load your profile.');
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [key, owner, current, attempt, user?.user_metadata?.full_name]);

  function persist(value = latest.current) {
    return queue(() => AsyncStorage.setItem(key, JSON.stringify(value)));
  }
  function edit(patch: Partial<CreatorDraft>) {
    latest.current = { ...latest.current, ...patch };
    setDraft(latest.current);
    setError('');
    void persist().catch(() => {
      if (current()) setError('Could not save this draft on your device.');
    });
  }
  async function run(action: () => Promise<void>, kind: 'photo' | 'other' = 'other') {
    if (lock.current || !current()) return;
    lock.current = true;
    setOperation(kind);
    setError('');
    try {
      await action();
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      lock.current = false;
      if (current()) setOperation(null);
    }
  }
  function start() {
    setStarted(true);
    setStep('profile');
    edit({});
  }
  function activate() {
    const value = latest.current;
    if (!value.name.trim()) {
      setError('Enter a display name.');
      return;
    }
    return run(async () => {
      if (!me) return;
      const patch = creatorProfilePatch(value, me);
      let next = Object.keys(patch).length ? await updateMyProfile(patch) : await ensureMe();
      if (!current() || next.userId !== owner) return;
      setMe(next);
      if (next.creatorStatus === 'NONE') next = await startCreatorOnboarding();
      if (!current() || next.userId !== owner) return;
      if (next.creatorStatus === 'ONBOARDING') next = await completeCreatorOnboarding();
      if (!current() || next.userId !== owner) return;
      if (next.creatorStatus !== 'ACTIVE') throw Error('Could not open your Studio. Try again.');
      setMe(next);
      setStep('ready');
      await queue(() => AsyncStorage.removeItem(key));
    });
  }
  function photo() {
    return run(async () => {
      const uri = await pickAndNormalizeAvatar();
      if (uri && current()) {
        const url = await uploadNormalizedAvatar(owner!, uri);
        if (current()) edit({ photo: url });
      }
    }, 'photo');
  }
  async function refreshConnections() {
    try {
      const snapshot = await listConnectedAccounts();
      if (current()) setConnected(snapshot);
    } catch {
      // The optional YouTube row reports unavailability. Profile editing remains available.
    }
  }

  function youtube() {
    return run(async () => {
      const account = pickProviderAccount(connected, 'youtube');
      if (account?.status === 'active') await disconnectConnectedAccount(account.id);
      else if (account?.status === 'needs_reauth') await reauthProviderWithBrowser(account.id);
      else await connectProviderWithBrowser('youtube');
      const snapshot = await listConnectedAccounts();
      if (current()) setConnected(snapshot);
    });
  }
  return {
    me,
    draft,
    step,
    setStep,
    started,
    start,
    edit,
    photo,
    youtube,
    refreshConnections,
    connected,
    loading,
    busy,
    uploadingPhoto: operation === 'photo',
    error,
    activate,
    retry: () => retry((n) => n + 1),
    leave: (exit: () => void) =>
      run(async () => {
        if (started && step !== 'ready') await persist();
        if (current()) exit();
      }),
  };
}
