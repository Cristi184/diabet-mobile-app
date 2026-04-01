-- Compliance & security: user consents table + RLS on all user/health data tables.
-- Run after existing migrations. No fake legal claims; owner customizes policy texts.

-- =============================================================================
-- 1. User consents (explicit consent for special-category health data)
-- =============================================================================
CREATE TABLE IF NOT EXISTS app_adf262f319_user_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_type text NOT NULL,
  version text NOT NULL DEFAULT 'v1.0',
  granted_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz NULL,
  UNIQUE(user_id, consent_type)
);

CREATE INDEX IF NOT EXISTS idx_user_consents_user_id ON app_adf262f319_user_consents(user_id);
CREATE INDEX IF NOT EXISTS idx_user_consents_withdrawn ON app_adf262f319_user_consents(user_id, consent_type) WHERE withdrawn_at IS NULL;

COMMENT ON TABLE app_adf262f319_user_consents IS 'Explicit consent records for GDPR/special-category data. consent_type: health_data, terms. withdrawn_at set on withdraw.';

ALTER TABLE app_adf262f319_user_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_consents_select_own" ON app_adf262f319_user_consents;
DROP POLICY IF EXISTS "user_consents_insert_own" ON app_adf262f319_user_consents;
DROP POLICY IF EXISTS "user_consents_update_own" ON app_adf262f319_user_consents;

CREATE POLICY "user_consents_select_own"
  ON app_adf262f319_user_consents FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "user_consents_insert_own"
  ON app_adf262f319_user_consents FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_consents_update_own"
  ON app_adf262f319_user_consents FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- =============================================================================
-- 2. RLS: glucose_readings
-- =============================================================================
ALTER TABLE app_adf262f319_glucose_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "glucose_readings_select" ON app_adf262f319_glucose_readings;
DROP POLICY IF EXISTS "glucose_readings_insert" ON app_adf262f319_glucose_readings;
DROP POLICY IF EXISTS "glucose_readings_update" ON app_adf262f319_glucose_readings;
DROP POLICY IF EXISTS "glucose_readings_delete" ON app_adf262f319_glucose_readings;

CREATE POLICY "glucose_readings_select" ON app_adf262f319_glucose_readings FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "glucose_readings_insert" ON app_adf262f319_glucose_readings FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "glucose_readings_update" ON app_adf262f319_glucose_readings FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "glucose_readings_delete" ON app_adf262f319_glucose_readings FOR DELETE TO authenticated USING (user_id = auth.uid());

-- =============================================================================
-- 3. RLS: meals
-- =============================================================================
ALTER TABLE app_adf262f319_meals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "meals_select" ON app_adf262f319_meals;
DROP POLICY IF EXISTS "meals_insert" ON app_adf262f319_meals;
DROP POLICY IF EXISTS "meals_update" ON app_adf262f319_meals;
DROP POLICY IF EXISTS "meals_delete" ON app_adf262f319_meals;

CREATE POLICY "meals_select" ON app_adf262f319_meals FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "meals_insert" ON app_adf262f319_meals FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "meals_update" ON app_adf262f319_meals FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "meals_delete" ON app_adf262f319_meals FOR DELETE TO authenticated USING (user_id = auth.uid());

-- =============================================================================
-- 4. RLS: lab_results
-- =============================================================================
ALTER TABLE app_adf262f319_lab_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lab_results_select" ON app_adf262f319_lab_results;
DROP POLICY IF EXISTS "lab_results_insert" ON app_adf262f319_lab_results;
DROP POLICY IF EXISTS "lab_results_update" ON app_adf262f319_lab_results;
DROP POLICY IF EXISTS "lab_results_delete" ON app_adf262f319_lab_results;

CREATE POLICY "lab_results_select" ON app_adf262f319_lab_results FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "lab_results_insert" ON app_adf262f319_lab_results FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "lab_results_update" ON app_adf262f319_lab_results FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "lab_results_delete" ON app_adf262f319_lab_results FOR DELETE TO authenticated USING (user_id = auth.uid());

-- =============================================================================
-- 5. RLS: insulin_logs
-- =============================================================================
ALTER TABLE app_adf262f319_insulin_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "insulin_logs_select" ON app_adf262f319_insulin_logs;
DROP POLICY IF EXISTS "insulin_logs_insert" ON app_adf262f319_insulin_logs;
DROP POLICY IF EXISTS "insulin_logs_update" ON app_adf262f319_insulin_logs;
DROP POLICY IF EXISTS "insulin_logs_delete" ON app_adf262f319_insulin_logs;

CREATE POLICY "insulin_logs_select" ON app_adf262f319_insulin_logs FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "insulin_logs_insert" ON app_adf262f319_insulin_logs FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "insulin_logs_update" ON app_adf262f319_insulin_logs FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "insulin_logs_delete" ON app_adf262f319_insulin_logs FOR DELETE TO authenticated USING (user_id = auth.uid());

-- =============================================================================
-- 6. RLS: treatment_plans (patient sees own plans)
-- =============================================================================
ALTER TABLE app_adf262f319_treatment_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "treatment_plans_select_patient" ON app_adf262f319_treatment_plans;
CREATE POLICY "treatment_plans_select_patient" ON app_adf262f319_treatment_plans FOR SELECT TO authenticated
  USING (patient_id = auth.uid());

-- =============================================================================
-- 7. treatment_items: already has patient insert/update; ensure RLS enabled
-- =============================================================================
ALTER TABLE app_adf262f319_treatment_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "treatment_items_patient_select" ON app_adf262f319_treatment_items;
CREATE POLICY "treatment_items_patient_select" ON app_adf262f319_treatment_items FOR SELECT TO authenticated
  USING (
    treatment_plan_id IN (SELECT id FROM app_adf262f319_treatment_plans WHERE patient_id = auth.uid())
  );

DROP POLICY IF EXISTS "treatment_items_patient_delete" ON app_adf262f319_treatment_items;
CREATE POLICY "treatment_items_patient_delete" ON app_adf262f319_treatment_items FOR DELETE TO authenticated
  USING (
    treatment_plan_id IN (SELECT id FROM app_adf262f319_treatment_plans WHERE patient_id = auth.uid())
  );

-- =============================================================================
-- 8. RLS: invite_codes
-- =============================================================================
ALTER TABLE app_adf262f319_invite_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "invite_codes_select" ON app_adf262f319_invite_codes;
DROP POLICY IF EXISTS "invite_codes_insert" ON app_adf262f319_invite_codes;
DROP POLICY IF EXISTS "invite_codes_update" ON app_adf262f319_invite_codes;

CREATE POLICY "invite_codes_select" ON app_adf262f319_invite_codes FOR SELECT TO authenticated USING (patient_id = auth.uid());
CREATE POLICY "invite_codes_insert" ON app_adf262f319_invite_codes FOR INSERT TO authenticated WITH CHECK (patient_id = auth.uid());
CREATE POLICY "invite_codes_update" ON app_adf262f319_invite_codes FOR UPDATE TO authenticated USING (patient_id = auth.uid()) WITH CHECK (patient_id = auth.uid());

-- =============================================================================
-- 9. RLS: chat_messages
-- =============================================================================
ALTER TABLE app_adf262f319_chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_messages_select" ON app_adf262f319_chat_messages;
DROP POLICY IF EXISTS "chat_messages_insert" ON app_adf262f319_chat_messages;
DROP POLICY IF EXISTS "chat_messages_update" ON app_adf262f319_chat_messages;
DROP POLICY IF EXISTS "chat_messages_delete" ON app_adf262f319_chat_messages;

CREATE POLICY "chat_messages_select" ON app_adf262f319_chat_messages FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "chat_messages_insert" ON app_adf262f319_chat_messages FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "chat_messages_update" ON app_adf262f319_chat_messages FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "chat_messages_delete" ON app_adf262f319_chat_messages FOR DELETE TO authenticated USING (user_id = auth.uid());

-- =============================================================================
-- 10. RLS: messages (direct messages – participant can see; sender insert; receiver update read)
-- =============================================================================
ALTER TABLE app_adf262f319_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select" ON app_adf262f319_messages;
DROP POLICY IF EXISTS "messages_insert" ON app_adf262f319_messages;
DROP POLICY IF EXISTS "messages_update" ON app_adf262f319_messages;

CREATE POLICY "messages_select" ON app_adf262f319_messages FOR SELECT TO authenticated
  USING (sender_id = auth.uid() OR receiver_id = auth.uid());
CREATE POLICY "messages_insert" ON app_adf262f319_messages FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid());
CREATE POLICY "messages_update" ON app_adf262f319_messages FOR UPDATE TO authenticated
  USING (receiver_id = auth.uid() OR sender_id = auth.uid())
  WITH CHECK (receiver_id = auth.uid() OR sender_id = auth.uid());

-- =============================================================================
-- 11. RLS: care_relations (patient or caregiver can see; patient can delete)
-- =============================================================================
ALTER TABLE app_adf262f319_care_relations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "care_relations_select" ON app_adf262f319_care_relations;
DROP POLICY IF EXISTS "care_relations_delete_patient" ON app_adf262f319_care_relations;

CREATE POLICY "care_relations_select" ON app_adf262f319_care_relations FOR SELECT TO authenticated
  USING (patient_id = auth.uid() OR caregiver_id = auth.uid());
CREATE POLICY "care_relations_delete_patient" ON app_adf262f319_care_relations FOR DELETE TO authenticated
  USING (patient_id = auth.uid());
