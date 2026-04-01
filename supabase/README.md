# Supabase – Diabet app

## Edge Function: AI Chat (cu vision)

Funcția `app_adf262f319_ai_chat` răspunde la mesaje din chat-ul AI și poate analiza și imagini (vision).

### Body request

- `message` (string) – mesajul utilizatorului
- `image_base64` (string, opțional) – imagine în base64

Când există `image_base64`, se folosește modelul **gpt-4o** (vision) ca să „vadă” poza și să răspundă în funcție de conținut (mâncare, etichete, valori etc.).

### Secret necesar

1. Supabase Dashboard → proiectul tău → **Project Settings** → **Edge Functions**
2. La **Secrets** adaugă:
   - **Name:** `OPENAI_API_KEY`
   - **Value:** cheia ta de API OpenAI (din [platform.openai.com](https://platform.openai.com/api-keys))

Fără acest secret, funcția returnează eroare 500.

### Deploy

Din rădăcina proiectului (unde e `supabase/`):

```bash
npx supabase functions deploy app_adf262f319_ai_chat
```

Sau cu Supabase CLI instalat global:

```bash
supabase functions deploy app_adf262f319_ai_chat
```

### Răspuns

- Succes: `{ "response": "..." }`
- Eroare: `{ "error": "..." }` cu status 400/500

---

## Migrări și RLS

Migrările și politicile RLS pentru tabele (inclusiv `treatment_items`) sunt în `migrations/`. Rulează migrările prin Supabase Dashboard sau `supabase db push` după ce ai link-uit proiectul.
