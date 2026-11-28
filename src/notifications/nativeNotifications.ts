import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

const canLoadNativeNotifications =
  Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

// Expo Go raises an Android startup error as soon as the push module is evaluated.
export const nativeNotifications: typeof import('expo-notifications') | null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  canLoadNativeNotifications ? require('expo-notifications') : null;
