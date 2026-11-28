import type { SupabaseClient } from '@supabase/supabase-js';

type Auth = Pick<SupabaseClient['auth'], 'resetPasswordForEmail' | 'exchangeCodeForSession' | 'updateUser' | 'signOut' | 'getUser'>;
export type RecoveryState = { phase: 'idle' | 'checking' | 'ready' | 'saving' | 'finishing' | 'invalid' | 'success'; error?: string };
export const recoveryMessage = 'Dacă există un cont pentru această adresă, vei primi un email cu instrucțiuni. Verifică și folderul Spam.';
export const invalidLinkMessage = 'Linkul este invalid, expirat sau a fost deja folosit. Solicită un link nou pe acest dispozitiv și deschide-l aici.';
export function normalizeEmail(value: string) {
  const email = value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Introdu o adresă de email validă.');
  return email;
}
export function authError(error: unknown) {
  const e = error as { status?: number; code?: string } | null;
  if (e?.status === 429 || e?.code === 'over_email_send_rate_limit' || e?.code === 'over_request_rate_limit') return 'Prea multe solicitări. Așteaptă câteva minute și încearcă din nou.';
  if (e?.code === 'weak_password') return 'Parola nu respectă politica de securitate. Alege o parolă mai lungă și mai complexă.';
  if (e?.code === 'same_password') return 'Alege o parolă diferită de cea anterioară.';
  if (e?.code === 'session_not_found' || e?.code === 'refresh_token_not_found' || e?.status === 401 || e?.status === 403) return invalidLinkMessage;
  return 'Operațiunea nu a reușit. Verifică conexiunea și încearcă din nou.';
}
export function passwordError(password: string, confirmation: string, minimum: number) {
  if (password.length < minimum) return `Parola trebuie să aibă cel puțin ${minimum} caractere.`;
  if (password !== confirmation) return 'Parolele nu coincid.';
  return null;
}
export function recoveryRedirect(platform: string, origin?: string) {
  if (platform !== 'web') return 'glucontrol://recover-password';
  if (!origin) throw new Error('Adresa aplicației web nu este disponibilă.');
  const url = new URL(origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('Resetarea parolei necesită o adresă HTTPS.');
  return `${url.origin}/recover-password`;
}
export function parseRecoveryLink(raw: string, redirect: string): { code?: string } | null {
  try {
    const url = new URL(raw);
    const target = new URL(redirect);
    if (url.protocol !== target.protocol || url.host !== target.host || url.pathname !== target.pathname || url.username || url.password) return null;
    // Only PKCE is accepted. A normal session or a forged type=recovery flag is insufficient.
    const code = url.searchParams.get('code');
    if (url.searchParams.has('error') || url.searchParams.has('error_code') || url.hash || !code || url.searchParams.getAll('code').length !== 1) return {};
    return { code };
  } catch { return null; }
}

/** Single owner for requests, callback exchange and recovery authorization. No credentials are persisted here. */
export class PasswordRecovery {
  state: RecoveryState = { phase: 'idle' };
  private listeners = new Set<(state: RecoveryState) => void>();
  private requestBusy = false;
  private nextRequest = 0;
  private userId: string | null = null;
  private exchangeBusy = false;
  constructor(private auth: Auth, private now = () => Date.now(), private lifecycle = {
    mark: async () => {}, clear: async () => {},
  }) {}
  restoreInterruptedRecovery() {
    if (this.state.phase === 'idle') this.set({ phase: 'invalid', error: invalidLinkMessage });
  }
  subscribe(listener: (state: RecoveryState) => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private set(state: RecoveryState) { this.state = state; this.listeners.forEach(fn => fn(state)); }
  async request(email: string, redirectTo: string) {
    const normalized = normalizeEmail(email);
    if (this.requestBusy || this.now() < this.nextRequest) throw new Error('Așteaptă un minut înainte de a solicita alt email.');
    this.requestBusy = true;
    try {
      const { error } = await this.auth.resetPasswordForEmail(normalized, { redirectTo });
      if (error && error.code !== 'user_not_found') throw error;
      this.nextRequest = this.now() + 60_000;
    } catch (error) {
      if ((error as { status?: number })?.status === 429) this.nextRequest = this.now() + 60_000;
      throw new Error(authError(error));
    } finally { this.requestBusy = false; }
  }
  async open(raw: string, redirect: string, scrub: () => void) {
    const link = parseRecoveryLink(raw, redirect);
    if (!link) return false;
    scrub(); // Remove secrets before any network request or navigation.
    if (this.exchangeBusy || ['ready', 'saving', 'finishing', 'success'].includes(this.state.phase)) return true;
    this.exchangeBusy = true;
    this.userId = null;
    this.set({ phase: 'checking' });
    try {
      await this.lifecycle.mark();
      if (!link.code) throw new Error();
      const { data, error } = await this.auth.exchangeCodeForSession(link.code);
      if (error || (!('redirectType' in data) || data.redirectType !== 'PASSWORD_RECOVERY') || !data.session) throw new Error();
      const verified = await this.auth.getUser();
      if (verified.error || !verified.data.user || verified.data.user.id !== data.session.user.id) throw new Error();
      this.userId = verified.data.user.id;
      this.set({ phase: 'ready' });
    } catch {
      this.set({ phase: 'invalid', error: invalidLinkMessage });
    } finally { this.exchangeBusy = false; }
    return true;
  }
  onAuthEvent(event: string, userId?: string) {
    // Manual PKCE exchange emits SIGNED_IN in auth-js 2.95.3. Recovery authorization
    // comes from the SDK's verifier-bound redirectType, never an arbitrary auth event.
    if (event === 'PASSWORD_RECOVERY' && this.state.phase === 'idle') {
      this.set({ phase: 'invalid', error: invalidLinkMessage });
    }
    if (event === 'SIGNED_OUT' || (this.userId && userId !== this.userId)) this.invalidate();
  }
  invalidate() {
    if (this.state.phase === 'ready') {
      this.userId = null;
      this.set({ phase: 'invalid', error: invalidLinkMessage });
    }
  }
  async finish(password: string, confirmation: string, minimum: number) {
    if (this.state.phase !== 'ready' || !this.userId) throw new Error(invalidLinkMessage);
    const validation = passwordError(password, confirmation, minimum);
    if (validation) throw new Error(validation);
    this.set({ phase: 'saving' });
    try {
      const verified = await this.auth.getUser();
      if (verified.error || verified.data.user?.id !== this.userId) {
        this.userId = null;
        this.set({ phase: 'invalid', error: invalidLinkMessage });
        throw new Error(invalidLinkMessage);
      }
      const { error } = await this.auth.updateUser({ password });
      if (error) throw error;
    } catch (error) {
      if (this.userId) this.set({ phase: 'ready' });
      throw new Error(error instanceof Error && error.message === invalidLinkMessage ? invalidLinkMessage : authError(error));
    }
    this.userId = null;
    this.set({ phase: 'finishing' });
    await this.closeSession();
  }
  async closeSession() {
    if (this.state.phase !== 'finishing') throw new Error(invalidLinkMessage);
    try {
      const { error } = await this.auth.signOut({ scope: 'local' });
      if (error) throw error;
      await this.lifecycle.clear();
      this.set({ phase: 'success' });
    } catch { throw new Error('Parola a fost schimbată. Nu am putut închide sesiunea. Reîncearcă deconectarea.'); }
  }
  async dismiss() {
    if (['checking', 'saving', 'finishing'].includes(this.state.phase)) return;
    // Never expose an exchanged (including non-recovery) session to the dashboard.
    if (this.state.phase !== 'idle' && this.state.phase !== 'success') {
      const { error } = await this.auth.signOut({ scope: 'local' });
      if (error) throw new Error(authError(error));
    }
    await this.lifecycle.clear();
    this.userId = null;
    this.set({ phase: 'idle' });
  }
}
