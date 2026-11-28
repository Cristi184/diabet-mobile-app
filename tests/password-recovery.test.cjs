const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const path = require('node:path');
function loadTs(file) {
  const filename = path.resolve(__dirname, '..', file);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = module.paths;
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
  return mod.exports;
}
const { PasswordRecovery, normalizeEmail, parseRecoveryLink, recoveryRedirect, passwordError, recoveryMessage } = loadTs('lib/password-recovery.ts');
const target = 'glucontrol://recover-password';
const url = `${target}?code=synthetic-code`;
function fixture(overrides = {}) {
  const calls = [];
  const user = { id: 'synthetic-user' };
  const auth = {
    resetPasswordForEmail: async (...args) => { calls.push(['reset', ...args]); return { error: null }; },
    exchangeCodeForSession: async () => { calls.push(['exchange']); return { data: { session: { user }, redirectType: 'PASSWORD_RECOVERY' }, error: null }; },
    getUser: async () => ({ data: { user }, error: null }),
    updateUser: async (...args) => { calls.push(['update', ...args]); return { error: null }; },
    signOut: async (...args) => { calls.push(['logout', ...args]); return { error: null }; },
    ...overrides,
  };
  const recovery = new PasswordRecovery(auth, () => 1000);
  const open = () => recovery.open(url, target, () => calls.push(['scrub']));
  return { recovery, auth, calls, open };
}
test('valid email is trimmed and receives explicit native redirect', async () => {
  const f = fixture(); await f.recovery.request(' test@example.invalid ', target);
  assert.deepEqual(f.calls[0], ['reset', 'test@example.invalid', { redirectTo: target }]);
});
test('invalid email never reaches Supabase', async () => {
  const f = fixture(); await assert.rejects(f.recovery.request('bad email', target), /validă/); assert.equal(f.calls.length, 0);
});
test('unknown account has the same neutral success as existing account', async () => {
  const f = fixture({ resetPasswordForEmail: async () => ({ error: { code: 'user_not_found' } }) });
  await f.recovery.request('absent@example.invalid', target); assert.match(recoveryMessage, /Dacă există/);
});
test('network errors are sanitized and allow retry', async () => {
  let count = 0;
  const f = fixture({ resetPasswordForEmail: async () => { if (++count === 1) throw new Error('secret'); return { error: null }; } });
  await assert.rejects(f.recovery.request('test@example.invalid', target), /conexiunea/);
  await f.recovery.request('test@example.invalid', target);
});
test('rate limits provide Romanian message and cooldown', async () => {
  const f = fixture({ resetPasswordForEmail: async () => ({ error: { status: 429 } }) });
  await assert.rejects(f.recovery.request('test@example.invalid', target), /Prea multe/);
  await assert.rejects(f.recovery.request('test@example.invalid', target), /minut/);
});
test('concurrent request is rejected without a second email', async () => {
  let resolve; const f = fixture({ resetPasswordForEmail: () => new Promise(r => { resolve = r; }) });
  const pending = f.recovery.request('test@example.invalid', target);
  await assert.rejects(f.recovery.request('test@example.invalid', target), /minut/); resolve({ error: null }); await pending;
});
test('valid cold-start callback scrubs before exchange and authorizes recovery', async () => {
  const f = fixture(); await f.open(); assert.equal(f.recovery.state.phase, 'ready'); assert.deepEqual(f.calls.slice(0, 2), [['scrub'], ['exchange']]);
});
test('warm callback replaces an existing session only after verified exchange', async () => {
  const f = fixture(); assert.equal(f.recovery.state.phase, 'idle'); await f.open(); assert.equal(f.recovery.state.phase, 'ready');
});
test('expired or consumed code is rejected', async () => {
  const f = fixture({ exchangeCodeForSession: async () => ({ data: {}, error: { code: 'flow_state_expired' } }) });
  await f.open(); assert.equal(f.recovery.state.phase, 'invalid'); assert.match(f.recovery.state.error, /expirat/);
});
test('callback with no verifier / another device fails safely', async () => {
  const f = fixture({ exchangeCodeForSession: async () => ({ data: {}, error: { code: 'pkce_code_verifier_not_found' } }) }); await f.open(); assert.equal(f.recovery.state.phase, 'invalid');
});
test('normal sign-in code cannot authorize recovery', async () => {
  const f = fixture({ exchangeCodeForSession: async () => ({ data: { session: { user: { id: 'synthetic-user' } }, redirectType: null }, error: null }) });
  await f.open(); assert.equal(f.recovery.state.phase, 'invalid'); await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8));
});
test('direct form navigation cannot use an existing normal session', async () => {
  const f = fixture(); await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8), /invalid/); assert.equal(f.calls.length, 0);
});
test('mismatched passwords do not call updateUser', async () => {
  const f = fixture(); await f.open(); await assert.rejects(f.recovery.finish('abcdefgh', 'different', 8), /coincid/); assert.ok(!f.calls.some(c => c[0] === 'update'));
});
test('server policy rejection retains editable recovery state', async () => {
  const f = fixture({ updateUser: async () => ({ error: { code: 'weak_password' } }) }); await f.open();
  await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8), /politica/); assert.equal(f.recovery.state.phase, 'ready');
});
test('success updates once, closes only local session and requires fresh login', async () => {
  const f = fixture(); await f.open(); await f.recovery.finish('abcdefgh', 'abcdefgh', 8);
  assert.equal(f.recovery.state.phase, 'success'); assert.deepEqual(f.calls.at(-1), ['logout', { scope: 'local' }]);
  await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8));
});
test('cleanup failure can retry logout without resubmitting password', async () => {
  let attempts = 0; const f = fixture({ signOut: async () => ({ error: ++attempts === 1 ? { status: 500 } : null }) });
  await f.open(); await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8), /schimbată/);
  assert.equal(f.recovery.state.phase, 'finishing'); await f.recovery.closeSession();
  assert.equal(f.recovery.state.phase, 'success'); assert.equal(f.calls.filter(c => c[0] === 'update').length, 1);
});
test('session account change prevents password update', async () => {
  const f = fixture(); await f.open(); f.auth.getUser = async () => ({ data: { user: { id: 'other-user' } }, error: null });
  await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8), /invalid/); assert.equal(f.recovery.state.phase, 'invalid');
});
test('duplicate callbacks are exchanged once', async () => {
  const f = fixture(); await Promise.all([f.open(), f.open()]); assert.equal(f.calls.filter(c => c[0] === 'exchange').length, 1);
});
test('signout invalidates active recovery and event alone cannot grant it', async () => {
  const f = fixture(); await f.open(); f.recovery.onAuthEvent('SIGNED_OUT'); assert.equal(f.recovery.state.phase, 'invalid');
  const g = fixture(); g.recovery.onAuthEvent('PASSWORD_RECOVERY', 'synthetic-user'); assert.notEqual(g.recovery.state.phase, 'ready');
});
test('malformed, duplicate, spoofed-origin and legacy implicit URLs are safe', () => {
  assert.equal(parseRecoveryLink('https://evil.invalid/recover-password?code=x', target), null);
  assert.deepEqual(parseRecoveryLink(`${target}?code=a&code=b`, target), {});
  assert.deepEqual(parseRecoveryLink(`${target}#access_token=secret&type=recovery`, target), {});
  assert.deepEqual(parseRecoveryLink(`${target}?error_code=otp_expired`, target), {});
  assert.equal(parseRecoveryLink('not a url', target), null);
});
test('web redirects require HTTPS except localhost', () => {
  assert.equal(recoveryRedirect('web', 'https://example.invalid/path'), 'https://example.invalid/recover-password');
  assert.equal(recoveryRedirect('web', 'http://localhost:8081'), 'http://localhost:8081/recover-password');
  assert.throws(() => recoveryRedirect('web', 'http://example.invalid'));
  assert.equal(recoveryRedirect('ios'), target); assert.equal(recoveryRedirect('android'), target);
});
test('local password validation and email normalization', () => {
  assert.match(passwordError('short', 'short', 8), /8/); assert.equal(normalizeEmail(' a@b.invalid '), 'a@b.invalid');
});

test('installed Supabase SDK: real PKCE verifier, callback, update, logout and login with mock HTTP only', async () => {
  const { createClient } = require('@supabase/supabase-js');
  const storage = new Map(); let serverPassword = 'old-password';
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'test@example.invalid', created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
  const token = () => ({ access_token: `e30.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.synthetic`, refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, user });
  const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetch = async (input, init = {}) => {
    const address = new URL(String(input)); assert.equal(address.origin, 'https://synthetic.supabase.co');
    const body = init.body ? JSON.parse(init.body) : {};
    if (address.pathname.endsWith('/recover')) { assert.ok(body.code_challenge); return response({}); }
    if (address.pathname.endsWith('/token')) {
      if (address.searchParams.get('grant_type') === 'pkce') { assert.ok(body.code_verifier); return response(token()); }
      return body.password === serverPassword ? response(token()) : response({ msg: 'Invalid login credentials', code: 'invalid_credentials' }, 400);
    }
    if (address.pathname.endsWith('/user')) {
      if (init.method === 'PUT') serverPassword = body.password;
      return response(user);
    }
    if (address.pathname.endsWith('/logout')) return response({});
    throw new Error('Unexpected mock endpoint');
  };
  const client = createClient('https://synthetic.supabase.co', 'synthetic-public-key', { global: { fetch }, auth: { flowType: 'pkce', detectSessionInUrl: false, autoRefreshToken: false, storage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); }, removeItem: key => { storage.delete(key); } } } });
  const recovery = new PasswordRecovery(client.auth);
  await recovery.request(user.email, target);
  await recovery.open(url, target, () => {});
  assert.equal(recovery.state.phase, 'ready');
  await recovery.finish('new-password', 'new-password', 8);
  assert.equal((await client.auth.getSession()).data.session, null);
  assert.ok((await client.auth.signInWithPassword({ email: user.email, password: 'old-password' })).error);
  assert.equal((await client.auth.signInWithPassword({ email: user.email, password: 'new-password' })).error, null);
  await client.auth.signOut({ scope: 'local' });
});

test('interrupted recovery never becomes a normal session on restart', async () => {
  const f = fixture(); f.recovery.restoreInterruptedRecovery();
  assert.equal(f.recovery.state.phase, 'invalid'); await assert.rejects(f.recovery.finish('abcdefgh', 'abcdefgh', 8));
});
test('persistent marker is written before exchange and cleared only after signout', async () => {
  const order = []; const f = fixture({ exchangeCodeForSession: async () => { order.push('exchange'); return { data: { session: { user: { id: 'synthetic-user' } }, redirectType: 'PASSWORD_RECOVERY' }, error: null }; }, signOut: async () => { order.push('logout'); return { error: null }; } });
  const r = new PasswordRecovery(f.auth, () => 1000, { mark: async () => { order.push('mark'); }, clear: async () => { order.push('clear'); } });
  await r.open(url, target, () => {}); await r.finish('abcdefgh', 'abcdefgh', 8);
  assert.deepEqual(order, ['mark', 'exchange', 'logout', 'clear']);
});
const { createSecureAuthStorage } = loadTs('lib/secure-auth-storage.ts');
function memoryStore() {
  const data = new Map(); return { data, getItem: async key => data.get(key) ?? null, setItem: async (key, value) => { data.set(key, value); }, removeItem: async key => { data.delete(key); } };
}
test('large Unicode sessions are encrypted in bounded chunks and migrate plaintext once', async () => {
  const secure = memoryStore(), legacy = memoryStore(); const value = JSON.stringify({ token: 'synthetic', name: 'ș🩺'.repeat(2500) });
  await legacy.setItem('auth', value); const storage = createSecureAuthStorage(secure, legacy);
  assert.equal(await storage.getItem('auth'), value); assert.equal(await legacy.getItem('auth'), null);
  assert.ok([...secure.data.values()].every(v => Buffer.byteLength(v) <= 1500));
  await storage.setItem('auth', 'new'); assert.equal(await storage.getItem('auth'), 'new');
  await storage.removeItem('auth'); assert.equal(secure.data.size, 0);
});
test('secure write failure preserves prior committed value and never writes plaintext', async () => {
  const secure = memoryStore(), legacy = memoryStore(); const storage = createSecureAuthStorage(secure, legacy);
  await storage.setItem('auth', 'previous'); const write = secure.setItem;
  secure.setItem = async (key, value) => { if (key.endsWith('.1')) throw new Error('native storage failed'); await write(key, value); };
  await assert.rejects(storage.setItem('auth', 'x'.repeat(4000))); assert.equal(await storage.getItem('auth'), 'previous'); assert.equal(legacy.data.size, 0);
});

test('web static rendering never accesses browser storage or legacy AsyncStorage', async () => {
  const { createWebAuthStorage } = loadTs('lib/secure-auth-storage.ts');
  const fail = async () => { throw new Error('SSR must not access browser APIs'); };
  const storage = createWebAuthStorage(() => null, { getItem: fail, setItem: fail, removeItem: fail });
  assert.equal(await storage.getItem('auth'), null); await storage.setItem('auth', 'synthetic'); await storage.removeItem('auth');
});
test('web stores only verifier on disk, removes old tokens and shares verifier across tabs', async () => {
  const { createWebAuthStorage } = loadTs('lib/secure-auth-storage.ts');
  const data = new Map(), legacy = memoryStore(); await legacy.setItem('auth', 'old-token');
  const browser = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const first = createWebAuthStorage(() => browser, legacy), second = createWebAuthStorage(() => browser, legacy);
  await first.setItem('auth', 'synthetic-session'); await first.setItem('auth-code-verifier', 'synthetic-verifier');
  assert.equal(data.has('auth'), false); assert.equal(legacy.data.has('auth'), false);
  assert.equal(await first.getItem('auth'), 'synthetic-session'); assert.equal(await second.getItem('auth'), null);
  assert.equal(await second.getItem('auth-code-verifier'), 'synthetic-verifier');
});
