-- =============================================================================
-- 003 — Security Hardening:
--   1. Make member-photos storage bucket private with section-scoped SELECT
--      and WITH CHECK on UPDATE.
--   2. Revoke default table privileges on public.* from anon (defense-in-depth).
--   3. Revoke EXECUTE on set_updated_at() from PUBLIC and anon.
-- =============================================================================

-- 1. Switch member-photos bucket to private (served via signed URLs)
UPDATE storage.buckets
SET public = FALSE
WHERE id = 'member-photos';

-- Replace public read policy with authenticated + section-scoped read
DROP POLICY IF EXISTS "member_photos_public_read" ON storage.objects;
DROP POLICY IF EXISTS "member_photos_authenticated_read" ON storage.objects;

CREATE POLICY "member_photos_authenticated_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'member-photos'
    AND (
      public.current_user_role() = 'owner'
      OR (storage.foldername(name))[1] = public.current_user_section()
      OR (storage.foldername(name))[1] = 'branding'
    )
  );

-- Add explicit WITH CHECK to staff update policy
DROP POLICY IF EXISTS "member_photos_staff_update" ON storage.objects;

CREATE POLICY "member_photos_staff_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'member-photos'
    AND (
      public.current_user_role() = 'owner'
      OR (storage.foldername(name))[1] = public.current_user_section()
    )
  )
  WITH CHECK (
    bucket_id = 'member-photos'
    AND (
      public.current_user_role() = 'owner'
      OR (storage.foldername(name))[1] = public.current_user_section()
    )
  );

-- 2. Defense-in-depth: revoke unnecessary default privileges from anon
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon;
