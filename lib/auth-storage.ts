import AsyncStorage from '@react-native-async-storage/async-storage';
import { createWebAuthStorage } from './secure-auth-storage';

// Metro selects auth-storage.native.ts on Android/iOS. Keep native modules out of web/SSR.
export const authStorage = createWebAuthStorage(
  () => typeof window === 'undefined' ? null : window.localStorage,
  AsyncStorage,
);
