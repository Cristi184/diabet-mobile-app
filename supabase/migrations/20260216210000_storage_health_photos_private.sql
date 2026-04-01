-- Storage: RLS on storage.objects so only the owning user can read/write their folder.
-- Path format: {user_id}/{meals|labs}/...
-- Ensure the bucket "health-photos" exists and is private (Dashboard or API). This migration only adds policies.
-- RLS on storage.objects: only authenticated user can access their own folder (first path segment = user_id)
DROP POLICY IF EXISTS "health_photos_select_own" ON storage.objects;
DROP POLICY IF EXISTS "health_photos_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "health_photos_update_own" ON storage.objects;
DROP POLICY IF EXISTS "health_photos_delete_own" ON storage.objects;

CREATE POLICY "health_photos_select_own"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'health-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "health_photos_insert_own"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'health-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "health_photos_update_own"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'health-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'health-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "health_photos_delete_own"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'health-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
