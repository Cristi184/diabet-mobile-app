import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '@/contexts/auth';

export function RecoveryNavigation({ children }: { children: React.ReactNode }) {
  const { initializing, recovery } = useAuth();
  const pathname = usePathname();
  useEffect(() => {
    if (!initializing && recovery.phase !== 'idle' && pathname !== '/recover-password') {
      router.replace('/recover-password');
    }
  }, [initializing, recovery.phase, pathname]);
  // Keep the navigator mounted so replace() is safe; individual routes also guard recovery.
  return <>{children}{initializing || (recovery.phase !== 'idle' && pathname !== '/recover-password') ? <View style={{ position: 'absolute', inset: 0, backgroundColor: '#fff', justifyContent: 'center' }}><ActivityIndicator accessibilityLabel="Se verifică sesiunea" /></View> : null}</>;
}
