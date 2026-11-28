import { parseRecoveryLink } from '../lib/password-recovery';

// Expo Router must never put auth codes/tokens into navigation state.
// AuthProvider independently consumes the original URL via expo-linking.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return parseRecoveryLink(path, 'glucontrol://recover-password') !== null ? '/recover-password' : path;
}
