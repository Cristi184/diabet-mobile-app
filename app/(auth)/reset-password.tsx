import React, { useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { normalizeEmail, recoveryMessage } from '@/lib/password-recovery';

import { ThemedText } from '@/components/themed-text';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/contexts/auth';

export default function ResetPasswordScreen() {
  const { resetPassword } = useAuth();
  const colorScheme = useColorScheme() ?? 'light';
  const tint = Colors[colorScheme].tint;
  const insets = useSafeAreaInsets();

  const submitting = useRef(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const canSubmit = useMemo(() => { try { normalizeEmail(email); return true; } catch { return false; } }, [email]);

  return (
    <View style={[styles.screen, { backgroundColor: Colors[colorScheme].background, paddingTop: insets.top + 18 }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
        <ThemedText type="title">Resetare parolă</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>Trimitem un email cu instrucțiuni</ThemedText>

        <View style={styles.card}>
          <ThemedText style={styles.label}>Email</ThemedText>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="email@exemplu.ro"
            placeholderTextColor="rgba(127,127,127,0.7)"
            style={[styles.input, { color: Colors[colorScheme].text, borderColor: 'rgba(127,127,127,0.25)' }]}
          />

          {email.length > 0 && !canSubmit ? <ThemedText style={{ color: '#ef4444' }}>Introdu o adresă de email validă.</ThemedText> : null}
          {error ? <ThemedText style={{ color: '#ef4444' }}>{error}</ThemedText> : null}
          {success ? <ThemedText style={{ color: '#22c55e' }}>{success}</ThemedText> : null}

          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit || busy}
            onPress={async () => {
              if (submitting.current) return;
              submitting.current = true;
              setError(null);
              setSuccess(null);
              setBusy(true);
              try {
                await resetPassword(email);
                setSuccess(recoveryMessage);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Eroare la resetare');
              } finally {
                submitting.current = false;
                setBusy(false);
              }
            }}
            style={({ pressed }) => [
              styles.primaryButton,
              { backgroundColor: tint, opacity: !canSubmit || busy ? 0.5 : pressed ? 0.85 : 1 },
            ]}>
            <ThemedText style={styles.primaryButtonText}>{busy ? 'Se trimite...' : 'Trimite email'}</ThemedText>
          </Pressable>

          <Pressable accessibilityRole="button" onPress={() => router.replace('/(auth)/login')}>
            <ThemedText style={{ color: tint, fontWeight: '800' }}>Înapoi la conectare</ThemedText>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 12 },
  container: { flex: 1, gap: 12 },
  card: {
    marginTop: 12,
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127,127,127,0.25)',
  },
  label: { opacity: 0.8 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    minHeight: 48,
  },
  primaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryButtonText: { color: 'white', fontWeight: '900' },
});


