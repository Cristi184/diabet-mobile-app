-- Soft delete: elemente șterse rămân în DB cu deleted_at setat (pentru istoric).
ALTER TABLE app_adf262f319_treatment_items
ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL;

COMMENT ON COLUMN app_adf262f319_treatment_items.deleted_at IS 'Setat la ștergere; NULL = element activ în plan.';
