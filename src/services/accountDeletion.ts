import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { supabase } from '@/src/services/supabase';
import { withRequestTimeout } from '@/src/services/requestTimeout';

const receiptKey = 'mystash.accountDeletion.receipt.v1';
type LocalReceipt = { token: string; owner?: string };
export type AccountDeletionStatus = 'pending' | 'completed' | 'missing';

async function readReceipt(): Promise<LocalReceipt | null> {
  const value = await AsyncStorage.getItem(receiptKey);
  return value ? JSON.parse(value) as LocalReceipt : null;
}

export async function hasAccountDeletionReceipt(): Promise<boolean> {
  return (await readReceipt()) !== null;
}

function apiUrl(path: string) {
  const api = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL?.replace(/\/$/, '');
  if (!api) throw new Error('Account deletion is temporarily unavailable.');
  return `${api}${path}`;
}

async function fetchDeletion(path: string, token: string, authorization?: string) {
  return withRequestTimeout(15_000, (signal) => fetch(apiUrl(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}),
    },
    body: JSON.stringify({ receipt: token }),
    signal,
  }));
}

export async function checkAccountDeletion(): Promise<AccountDeletionStatus> {
  const receipt = await readReceipt();
  if (!receipt) return 'missing';
  const response = await fetchDeletion('/account-deletion/status', receipt.token);
  if (response.status === 404) return 'missing';
  if (!response.ok) throw new Error('Could not check deletion status. Please try again.');
  const { status } = await response.json();
  if (status !== 'completed' && status !== 'pending') throw new Error('Deletion status is unavailable.');
  if (receipt.owner) await AsyncStorage.setItem(receiptKey, JSON.stringify({ token: receipt.token }));
  return status;
}

export async function requestAccountDeletion(owner: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || session.user.id !== owner) throw new Error('Sign in again to delete your account.');

  const previous = await readReceipt();
  const token = previous?.owner === owner ? previous.token : randomUUID();
  // Store before sending because the server can commit even if the response is lost.
  await AsyncStorage.setItem(receiptKey, JSON.stringify({ token, owner }));
  try {
    const response = await fetchDeletion('/users/me/delete', token, session.access_token);
    if (response.status !== 202) throw new Error('Deletion request was not acknowledged.');
    await AsyncStorage.setItem(receiptKey, JSON.stringify({ token }));
  } catch {
    const status = await checkAccountDeletion().catch(() => 'missing');
    if (status === 'missing') throw new Error('Could not confirm the deletion request. Please try again.');
  }
}
