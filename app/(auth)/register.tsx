import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/contexts/auth';

export default function RegisterScreen() {
  const { signUpPatient, signIn } = useAuth();
  const colorScheme = useColorScheme() ?? 'light';
  const tint = Colors[colorScheme].tint;
  const insets = useSafeAreaInsets();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const canSubmit = useMemo(
    () => fullName.trim().length >= 2 && email.trim().length > 0 && password.length >= 6,
    [fullName, email, password]
  );

  return (
    <View style={[styles.screen, { backgroundColor: Colors[colorScheme].background, paddingTop: insets.top + 18 }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
        <ThemedText type="title">Creează cont</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>Doar cont pacient</ThemedText>

        <View style={styles.card}>
          <ThemedText style={styles.label}>Nume complet</ThemedText>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Nume Prenume"
            placeholderTextColor="rgba(127,127,127,0.7)"
            style={[styles.input, { color: Colors[colorScheme].text, borderColor: 'rgba(127,127,127,0.25)' }]}
          />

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

          <ThemedText style={styles.label}>Parolă (minim 6 caractere)</ThemedText>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="••••••••"
            placeholderTextColor="rgba(127,127,127,0.7)"
            style={[styles.input, { color: Colors[colorScheme].text, borderColor: 'rgba(127,127,127,0.25)' }]}
          />

          {error ? <ThemedText style={{ color: '#ef4444' }}>{error}</ThemedText> : null}
          {success ? <ThemedText style={{ color: '#22c55e' }}>{success}</ThemedText> : null}

          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit || busy}
            onPress={async () => {
              setError(null);
              setSuccess(null);
              setBusy(true);
              try {
                await signUpPatient({ email, password, fullName });
                // Try auto-login (works if email confirmation is off).
                try {
                  await signIn(email, password);
                  router.replace({
                    pathname: '/(auth)/onboarding',
                    params: { fullName: fullName.trim(), email: email.trim() },
                  });
                  return;
                } catch {
                  // If email confirmation is required, user must confirm then login.
                }
                setSuccess('Cont creat. Verifică email-ul pentru confirmare (dacă este necesar), apoi conectează-te pentru onboarding.');
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Eroare la înregistrare');
              } finally {
                setBusy(false);
              }
            }}
            style={({ pressed }) => [
              styles.primaryButton,
              { backgroundColor: tint, opacity: !canSubmit || busy ? 0.5 : pressed ? 0.85 : 1 },
            ]}>
            <ThemedText style={styles.primaryButtonText}>{busy ? 'Se creează...' : 'Creează cont'}</ThemedText>
          </Pressable>

          <Pressable accessibilityRole="button" onPress={() => router.replace('/(auth)/login')}>
            <ThemedText style={{ color: tint, fontWeight: '800' }}>Am deja cont</ThemedText>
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


