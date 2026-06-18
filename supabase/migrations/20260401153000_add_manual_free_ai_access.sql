-- Manual AI access grant toggle for support/admin use in Supabase.
ALTER TABLE user_subscriptions
ADD COLUMN IF NOT EXISTS has_free_ai_access boolean NOT NULL DEFAULT false;
