# Password recovery: implementation and release checklist

## Scope and findings

Repository: `Cristi184/diabet-mobile-app`, baseline `5807b9ae2e1f5b59fdd72156ef308811233ddaf8`.
Expo 54 / React Native 0.81 / Expo Router 6. App config supports Android, iOS and a static web export. Native scheme is `glucontrol`, bundle/application ID `com.crosty342.glucontrol`. There are no configured universal links, Android verified App Links or associated domains. The separate doctor website is outside this repository and has not been changed.

Original reset request had no `redirectTo`; URL detection was disabled and there was no callback consumer or recovery password form. A normal session could enter tabs, and tokens were persisted in AsyncStorage. There was no recovery-specific regression suite.

## Implemented flow

- Explicit PKCE with manual code exchange; no implicit token handling. Requests trim and validate email, deduplicate in-flight submissions, enforce a 60-second local cooldown, sanitize failures and give the same success message for unknown accounts.
- Native redirect: `glucontrol://recover-password`. Web redirect: current HTTPS origin plus `/recover-password`; localhost HTTP is permitted for development.
- One provider subscribes to initial and running-app URLs, with listener cleanup. Native intent rewriting removes credentials from navigation state; web callback immediately replaces the browser URL before exchange.
- Recovery is authorized only by successful PKCE exchange with the recovery verifier marker **and** server-validated user identity. An existing session, URL `type=recovery`, ordinary login code or standalone auth event cannot authorize the form.
- `auth-js` **2.95.3** returns a runtime `redirectType` of **`PASSWORD_RECOVERY`** for manually exchanged recovery codes. The public response type omits this field, so code safely narrows its presence and fails closed. Manual exchange emits `SIGNED_IN`; the handler also treats `PASSWORD_RECOVERY` events safely without awaiting Auth methods inside the callback. Supabase is pinned to the installed version, and the real SDK is exercised with mock HTTP to catch changes in this behavior.
- Recovery sessions are hidden from the public auth context; tabs and initial routing guard against dashboard entry. A non-sensitive persistent marker written before exchange blocks dashboard access after an interrupted reset/restart.
- New password form validates confirmation, permits visibility toggling, prevents double submission, handles server policy errors and rechecks user identity before updating. A failed local logout can be retried without updating the password again.
- On success, this device signs out with `scope: local`. Other sessions are **not claimed to be revoked**. Existing access-token expiry and Supabase policies still apply.
- Native auth storage now uses Expo SecureStore with ASCII chunks below 1500 bytes and a commit manifest. Existing AsyncStorage auth keys migrate once and are removed only after a successful secure write. Failures never fall back to plaintext. New native builds are required for the added native module.
- On web, access/refresh tokens are in memory only; refreshing the page requires signing in again. Only the short-lived PKCE verifier is persisted in browser localStorage so an email opened in another tab of the same browser can complete the exchange. No password or access/refresh token is written there. Browser storage remains accessible to same-origin scripts; prevent XSS and keep the callback free of third-party scripts.

## Supabase configuration: requires authorized review, not applied

Project previously identified as `Diabet` (`bxhrkgyfpepniulhvgqh`). Confirm deployment environment variables target the intended environment before testing. No production Auth API calls, emails, accounts or medical records were used for this work.

The checked-in `supabase/config.toml` only contains DB migration settings. It does not describe live Auth policy. Available Supabase tools do not expose Auth configuration; the dashboard inspection reached a sign-in page. Site URL, allowlist, actual password requirements, template, SMTP credentials/delivery, session policy and rate limits could not be verified. Do not push the CLI configuration to change live Auth settings.

| Setting | Exact action to review before release |
| --- | --- |
| Site URL | Verify the existing production web origin; keep the value required by other clients sharing this project. Do not globally replace it with a mobile scheme. Requests now supply their own redirect. |
| Redirect URLs | Add exact `glucontrol://recover-password`, the actual web origin followed by `/recover-password`, and development `http://localhost:8081/recover-password` only if using that origin/port. Add other development origins individually. Avoid broad production wildcards. |
| Recovery template | Use a link whose href is `{{ .ConfirmationURL }}`. Do not manually redirect to SiteURL, drop query parameters, use a signup token or replace the link with an incompatible token-hash flow. Suggested visible text: “Resetează parola”. |
| Password policy | Inspect actual minimum length, required character groups, leaked-password checks and reauthentication/MFA settings. Set `EXPO_PUBLIC_PASSWORD_MIN_LENGTH` to the actual minimum (default UX hint is 8, at least 6). The server remains authoritative. No policy was weakened. |
| SMTP | Verify configured sender/domain, DNS SPF/DKIM/DMARC, SMTP delivery, quotas and reset email throttles with a disposable test mailbox in a non-production project. Never expose SMTP credentials in the app. |
| Session policy | Review desired all-device revocation policy separately. This change intentionally closes only the current device after reset. |
| Web hosting | Serve the exported `/recover-password` route directly over HTTPS. Exclude callback query strings from access logs and analytics. Add `Referrer-Policy: no-referrer` and avoid third-party callback scripts. |
| Native builds | Rebuild Android/iOS with the SecureStore plugin. Keep scheme `glucontrol`; test using a development client or standalone build. Expo Go callback URLs are not supported. Install only one app with this scheme during testing. |

## Validation performed

- First run: **16/23 passed, 7 failed**. Tests, including the actual installed SDK with mock HTTP, exposed the incorrect lowercase `recovery` marker assumption. Corrected to the SDK's `PASSWORD_RECOVERY`, reran: **23/23 passed**.
- Added interrupted-recovery, secure-storage and web/SSR storage tests: **29/29 passed**. No real network requests are made by these tests; mock fetch rejects unexpected origins/endpoints.
- `npm run lint`: exit 0; **0 errors, 23 pre-existing warnings** in onboarding, home and settings.
- `npm run typecheck`: fails with **19 existing diagnostics**. A detached baseline worktree with the same installed dependencies produces the identical diagnostics: print options, IAP types, treatment item type inference, and Deno Edge Functions included in the app TS project. **Zero new diagnostics.** These unrelated modules were not changed.
- Strict isolated TypeScript check of recovery controller and secure storage: passed.
- `git diff --check`: passed.
- Static web export with synthetic environment variables: **blocked** by `__fbBatchedBridgeConfig is not set, cannot invoke native modules`. The unmodified baseline fails earlier on AsyncStorage accessing `window` during SSR; with only a temporary SSR guard applied in the detached comparison worktree, the same native-bridge failure reproduces. The new auth storage's SSR bug was fixed and covered by regression tests, and native storage imports were separated using Metro's `.native.ts` resolution. Existing app-wide web/native module compatibility still blocks an actual web export; no working web build is claimed.

Run locally:

```sh
npm ci --ignore-scripts
npm run test:recovery
npm run lint
npm run typecheck
```

The automated suite covers all 14 requested scenario categories at the controller/mock boundary, plus concurrent requests, callback deduplication, wrong account, normal-session rejection, untrusted URLs, persistent interruption and secure storage. The SDK integration uses real PKCE verifier generation, mocked email endpoint/code exchange/user update/local logout, then checks old-password rejection and new-password login against simulated server state. This does **not** establish actual SMTP delivery, server one-time-code enforcement, OS deep-link dispatch or UI behavior on a real phone.

## Device and browser acceptance test (not executed)

1. Use a separate non-production Supabase project and a dedicated disposable patient test account; do not reuse production users. Configure the allowlist and template above after review.
2. Build/install the development client with SecureStore and point its public environment variables to the test project. Confirm ordinary login/logout and encrypted-session migration on a disposable account.
3. Request reset from a padded email address; verify neutral success text, one email on repeated taps, cooldown and retry after offline/rate-limit errors.
4. With the app killed, open the received link on the same device. Expect recovery form, no dashboard and no code/token in navigation state.
5. Repeat with app backgrounded, foregrounded, and already signed in to another disposable test account. Confirm the server-verified recovery account is the only password updated.
6. Test confirmation mismatch and server policy rejection. Submit a valid new password; expect local signout and login screen. Old password should fail; new password should work.
7. Repeat the link after consumption, use an expired link and an old implicit link, and open a PKCE link in another browser/device. Expect safe rejection and a new-link option. Request a fresh link on that browser/device; PKCE requires the original verifier storage.
8. Kill the app or reload web during recovery. Expect safe rejection/new-link recovery; no dashboard entry using the interrupted session.
9. Interrupt logout after successful update; retry logout and confirm the password is not updated twice.
10. Repeat on Android, iOS and the web export, including a new tab in the same browser. Browser sessions are intentionally memory-only. Verify recovery URL scrubbing and direct static route hosting.
11. Confirm another device's session follows the existing server policy; do not infer immediate global invalidation from a password change.

## Remaining limitations

Live configuration, actual password policy, inbox delivery, physical devices/emulators and a real non-production Supabase Auth server were unavailable for end-to-end testing. OS lifecycle scenarios are simulated at the controller boundary, not device tests. PKCE links must be opened in the requesting installation/browser storage; stale, used, cross-device and old implicit links require a new request. Recovery authorization is intentionally memory-only: interruption requires requesting a new link. There is no claim of universal/App Link support or changes to the separate doctor dashboard. SecureStore migration and native plugin loading need real-device acceptance. Full-project TypeScript remains blocked by the verified baseline errors above. Web export remains blocked by the independently reproduced native-bridge problem, so web UI acceptance cannot be completed until that compatibility issue is resolved.

Official references: [password authentication](https://supabase.com/docs/guides/auth/passwords), [mobile deep linking](https://supabase.com/docs/guides/auth/native-mobile-deep-linking), [code exchange](https://supabase.com/docs/reference/javascript/auth-exchangecodeforsession), [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/).
