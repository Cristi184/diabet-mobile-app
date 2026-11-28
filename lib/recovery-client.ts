import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { PasswordRecovery, recoveryRedirect } from './password-recovery';
import { supabase } from './supabase';

const markerKey = 'glucontrol.recovery-in-progress';
export const passwordRecovery = new PasswordRecovery(supabase.auth, () => Date.now(), {
  mark: async () => { await AsyncStorage.setItem(markerKey, '1'); },
  clear: async () => { await AsyncStorage.removeItem(markerKey); },
});
export async function restoreInterruptedRecovery() {
  if (await AsyncStorage.getItem(markerKey)) passwordRecovery.restoreInterruptedRecovery();
}
export function getRecoveryRedirect() {
  return recoveryRedirect(Platform.OS, Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : undefined);
}
// This is a UX hint, not a replacement for Supabase's server-side password policy.
const configuredMinimum = Number(process.env.EXPO_PUBLIC_PASSWORD_MIN_LENGTH ?? 8);
export const passwordMinimum = Number.isInteger(configuredMinimum) && configuredMinimum >= 6 ? configuredMinimum : 8;
export function scrubRecoveryUrl() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.history.replaceState(null, '', '/recover-password');
  }
}
