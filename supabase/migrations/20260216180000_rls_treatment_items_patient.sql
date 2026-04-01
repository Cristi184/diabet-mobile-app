-- RLS: Permite pacienților să adauge și să editeze elemente în planul lor de tratament.
-- Fără aceste politici, "Adaugă element în plan" și "Editează" vor eșua în app.

DROP POLICY IF EXISTS "treatment_items_patient_insert" ON app_adf262f319_treatment_items;
DROP POLICY IF EXISTS "treatment_items_patient_update" ON app_adf262f319_treatment_items;

CREATE POLICY "treatment_items_patient_insert"
ON app_adf262f319_treatment_items
FOR INSERT
TO authenticated
WITH CHECK (
  treatment_plan_id IN (
    SELECT id FROM app_adf262f319_treatment_plans
    WHERE patient_id = auth.uid()
  )
);

CREATE POLICY "treatment_items_patient_update"
ON app_adf262f319_treatment_items
FOR UPDATE
TO authenticated
USING (
  treatment_plan_id IN (
    SELECT id FROM app_adf262f319_treatment_plans
    WHERE patient_id = auth.uid()
  )
)
WITH CHECK (
  treatment_plan_id IN (
    SELECT id FROM app_adf262f319_treatment_plans
    WHERE patient_id = auth.uid()
  )
);
