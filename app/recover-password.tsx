import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { invalidLinkMessage, passwordError } from '@/lib/password-recovery';
import { passwordMinimum, passwordRecovery } from '@/lib/recovery-client';

export default function RecoverPasswordScreen() {
  const { recovery, initializing } = useAuth();
  const scheme = useColorScheme() ?? 'light';
  const colors = Colors[scheme];
  const insets = useSafeAreaInsets();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const waiting = initializing || recovery.phase === 'checking' || recovery.phase === 'saving';
  const ready = recovery.phase === 'ready';
  const success = recovery.phase === 'success';
  const finishing = recovery.phase === 'finishing';
  async function submit() {
    if (busy.current) return;
    const validation = passwordError(password, confirmation, passwordMinimum);
    if (!finishing && validation) { setError(validation); return; }
    busy.current = true;
    setError(null);
    try {
      if (finishing) await passwordRecovery.closeSession();
      else await passwordRecovery.finish(password, confirmation, passwordMinimum);
      setPassword(''); setConfirmation('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Operațiunea nu a reușit.'); }
    finally { busy.current = false; }
  }
  async function leave(requestNew: boolean) {
    if (busy.current) return;
    busy.current = true;
    try {
      await passwordRecovery.dismiss();
      setPassword(''); setConfirmation('');
      router.replace(requestNew ? '/(auth)/reset-password' : '/(auth)/login');
    } catch (e) { setError(e instanceof Error ? e.message : 'Reîncearcă deconectarea.'); }
    finally { busy.current = false; }
  }
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.card} keyboardShouldPersistTaps="handled">
        <ThemedText type="title">{success ? 'Parola a fost schimbată' : 'Alege parola nouă'}</ThemedText>
        {waiting ? <ActivityIndicator accessibilityLabel="Se verifică recuperarea" /> : null}
        {ready ? <>
          <ThemedText>Folosește cel puțin {passwordMinimum} caractere. Serverul verifică și celelalte cerințe de securitate.</ThemedText>
          <TextInput accessibilityLabel="Parolă nouă" placeholder="Parolă nouă" placeholderTextColor="#888" value={password} onChangeText={setPassword} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} textContentType="newPassword" autoComplete="new-password" style={[styles.input, { color: colors.text }]} />
          <TextInput accessibilityLabel="Confirmă parola" placeholder="Confirmă parola" placeholderTextColor="#888" value={confirmation} onChangeText={setConfirmation} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} textContentType="newPassword" autoComplete="new-password" style={[styles.input, { color: colors.text }]} />
          <Pressable accessibilityRole="button" onPress={() => setVisible(!visible)}><ThemedText>{visible ? 'Ascunde parolele' : 'Arată parolele'}</ThemedText></Pressable>
        </> : null}
        {!waiting && !ready && !success && !finishing ? <ThemedText>{recovery.error ?? invalidLinkMessage}</ThemedText> : null}
        {error ? <ThemedText accessibilityRole="alert" style={{ color: '#ef4444' }}>{error}</ThemedText> : null}
        {finishing ? <ThemedText>Parola este schimbată. Finalizează deconectarea pentru a reveni la autentificare.</ThemedText> : null}
        {(ready || finishing) ? <Pressable accessibilityRole="button" style={[styles.button, { backgroundColor: colors.tint }]} onPress={() => void submit()}><ThemedText style={styles.buttonText}>{finishing ? 'Reîncearcă deconectarea' : 'Salvează parola'}</ThemedText></Pressable> : null}
        {!waiting && !finishing ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => void leave(!success)}><ThemedText>{success ? 'Înapoi la conectare' : 'Solicită un link nou'}</ThemedText></Pressable> : null}
        {success ? <ThemedText>Conectează-te cu parola nouă. Sesiunea de pe acest dispozitiv a fost închisă.</ThemedText> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  card: { padding: 24, gap: 18 },
  input: { borderWidth: 1, borderColor: '#888', borderRadius: 12, minHeight: 48, padding: 14 },
  button: { borderRadius: 12, minHeight: 48, padding: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: 'white', fontWeight: '800' },
});
