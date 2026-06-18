# Glucontrol

Aplicație mobilă (React Native / Expo) pentru pacienți cu diabet: monitorizare glicemie, jurnale (mese, tratamente, analize), plan de tratament și asistent AI.

## Screenshots

| Acasă | Jurnal mese | Tratament |
| --- | --- | --- |
| ![Acasă — grafic glucoză și acțiuni rapide](assets/screenshots/home.png) | ![Jurnal mese — interpretare AI](assets/screenshots/meals.png) | ![Jurnal tratament — insulină și doză](assets/screenshots/treatment.png) |

| Plan tratament | Chat AI |
| --- | --- |
| ![Plan de tratament](assets/screenshots/treatment-plan.png) | ![Chat AI — asistent glucoză și mese](assets/screenshots/ai-chat.png) |

_Screenshots use demo data only._

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Configure environment variables

   ```bash
   cp .env.example .env
   ```

   Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` from your Supabase project (Dashboard → Project Settings → API).

3. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Compliance & Security

This app implements GDPR-oriented compliance and security basics for health-related data. **Customize all legal texts and contact details before production.**

### Legal pages (templates)

- **Privacy Policy**: `app/privacy.tsx` — Edit content and replace `privacy@yourdomain.com` with your contact email and update the "Last updated" date.
- **Terms & Conditions**: `app/terms.tsx` — Edit content and replace `legal@yourdomain.com`, update the date.
- **Medical Disclaimer**: `app/medical-disclaimer.tsx` — Edit and update the date.

Links to these pages are in **Settings → Legal**. They are templates; the owner must adapt and have them legally reviewed.

### Consent for health data

- **Capture**: On first use (after onboarding), users must accept two checkboxes on the **Termeni & Politici** screen: (1) explicit consent to process health-related data, (2) agreement to Terms. Consent is stored in the `app_adf262f319_user_consents` table with a version string (e.g. `v1.0`) and timestamp.
- **Gating**: Health features (e.g. Jurnale / logs) are blocked until the user has an active (non-withdrawn) health_data consent in the DB. If consent is withdrawn (Settings → Consimțământ), no new health data is processed; existing records may remain stored but blocked as described in the UI.
- **Withdraw**: Users can view consent status and withdraw consent in **Settings → Consimțământ date de sănătate**. After withdrawal, they are redirected to the policies screen on next entry until they re-accept if they want to use health features again.

### Row Level Security (RLS)

All tables that hold user or health data have RLS enabled. Policies ensure authenticated users can only **SELECT / INSERT / UPDATE / DELETE** rows where they are the owner (e.g. `user_id = auth.uid()` or `patient_id = auth.uid()`). Applied to:

- `app_adf262f319_glucose_readings`, `app_adf262f319_meals`, `app_adf262f319_lab_results`, `app_adf262f319_insulin_logs`
- `app_adf262f319_treatment_plans`, `app_adf262f319_treatment_items`, `app_adf262f319_invite_codes`
- `app_adf262f319_chat_messages`, `app_adf262f319_messages`, `app_adf262f319_care_relations`
- `app_adf262f319_user_consents`

Storage bucket `health-photos` is protected by RLS on `storage.objects`: users can only read/write objects under their own folder (path prefix = `auth.uid()`). Ensure the bucket is **private** in the Supabase Dashboard.

Migrations: `supabase/migrations/20260216200000_compliance_consents_rls.sql` and `20260216210000_storage_health_photos_private.sql`. Run with `npx supabase db push` or via the Supabase SQL Editor.

### Environment variables

See `.env.example` for the client variables. Copy it to `.env` and fill in your values.

- **Client only** (Expo): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Set these in `.env` or in your build environment. The app uses the anon key only; **never** use `SUPABASE_SERVICE_ROLE_KEY` in the client.
- **Server / Edge Functions**: If you add server-side logic (e.g. delete user), use `SUPABASE_SERVICE_ROLE_KEY` only in that server/Edge Function environment, never in the app bundle. Set secrets with `supabase secrets set` — do not commit them.

### Data subject rights

- **Export my data**: Settings → **Exportă datele mele**. Downloads a JSON file with profile, glucose readings, meals, lab results, treatment logs, treatment plans/items, consents, invite codes, and chat messages. Implemented client-side; RLS ensures only the current user’s data is returned.
- **Delete my account**: Settings → **Șterge contul**. User types "DELETE" to confirm. The app calls the Edge Function `app_adf262f319_delete_user_account` (with the user’s JWT). That function must run on the server with the service role key to delete auth user and related data; the client never sees the service role key.

### Logging

Do not log sensitive health payloads (e.g. request/response bodies containing glucose, meals, or other health data) to the console or to external services.

---

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
