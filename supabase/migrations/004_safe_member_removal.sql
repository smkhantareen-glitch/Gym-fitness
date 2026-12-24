-- =============================================================================
-- 004 — Safe Member Removal, Owner-Only DELETE RLS & Lifecycle Statuses
--   1. Allow 'suspended' and 'archived' in public.members.status CHECK constraint.
--   2. Replace broad FOR ALL policy on public.members with granular policies:
--        - SELECT / INSERT / UPDATE: owner or assigned section staff
--        - DELETE: OWNER ONLY (blocks staff from permanently deleting members)
--   3. Add BEFORE DELETE trigger on public.members to automatically release any
--      assigned lockers back to 'available' (lockers.member_id uses ON DELETE SET NULL).
--   4. Guard freeze_member RPC against freezing suspended/archived members.
--   5. Add owner-only DELETE policy on storage.objects for private member-photos
--      so permanent member removal can clean up orphaned member photos.
-- =============================================================================

-- 1. Expand members.status CHECK constraint to support 'suspended' and 'archived'
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  FOR v_constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'members'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.members DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;
END
$$;

ALTER TABLE public.members
  ADD CONSTRAINT members_status_check
  CHECK (status IN ('active', 'frozen', 'expired', 'suspended', 'archived'));

-- 2. Replace FOR ALL policy on public.members with granular section + owner-only DELETE policies
DROP POLICY IF EXISTS "members_section_access" ON public.members;
DROP POLICY IF EXISTS "members_section_select" ON public.members;
DROP POLICY IF EXISTS "members_section_insert" ON public.members;
DROP POLICY IF EXISTS "members_section_update" ON public.members;
DROP POLICY IF EXISTS "members_owner_delete" ON public.members;

CREATE POLICY "members_section_select" ON public.members
  FOR SELECT TO authenticated
  USING (public.can_access_section(section));

CREATE POLICY "members_section_insert" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (public.can_access_section(section));

CREATE POLICY "members_section_update" ON public.members
  FOR UPDATE TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

CREATE POLICY "members_owner_delete" ON public.members
  FOR DELETE TO authenticated
  USING (public.current_user_role() = 'owner');

-- 3. Release any assigned lockers cleanly when a member is permanently deleted
--    (attendance, member_freeze_logs, and payments already cascade; pos_sales sets member_id NULL)
CREATE OR REPLACE FUNCTION public.release_lockers_on_member_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.lockers
  SET status = 'available',
      member_id = NULL,
      assigned_at = NULL,
      expires_at = NULL
  WHERE member_id = OLD.id
    AND status = 'assigned';
  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.release_lockers_on_member_delete() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_members_release_lockers_before_delete ON public.members;
CREATE TRIGGER trg_members_release_lockers_before_delete
  BEFORE DELETE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.release_lockers_on_member_delete();

-- 4. Prevent freeze_member RPC from freezing suspended or archived members
CREATE OR REPLACE FUNCTION public.freeze_member(
  p_member_id UUID,
  p_reason TEXT DEFAULT 'Member Hold Request',
  p_client_sync_id UUID DEFAULT gen_random_uuid()
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.members;
BEGIN
  SELECT * INTO v_member FROM public.members WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found';
  END IF;
  IF NOT public.can_access_section(v_member.section) THEN
    RAISE EXCEPTION 'Access denied for section %', v_member.section;
  END IF;
  IF v_member.status IN ('suspended', 'archived') THEN
    RAISE EXCEPTION 'Cannot freeze a % member; restore the member first', v_member.status;
  END IF;
  IF v_member.status = 'frozen' THEN
    RETURN v_member;
  END IF;

  UPDATE public.members
  SET status = 'frozen',
      frozen_at = CURRENT_DATE,
      freeze_reason = p_reason
  WHERE id = p_member_id
  RETURNING * INTO v_member;

  INSERT INTO public.member_freeze_logs (member_id, section, frozen_at, reason, performed_by, client_sync_id)
  VALUES (p_member_id, v_member.section, CURRENT_DATE, p_reason, auth.uid(), p_client_sync_id)
  ON CONFLICT (client_sync_id) DO NOTHING;

  RETURN v_member;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.freeze_member(UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.freeze_member(UUID, TEXT, UUID) TO authenticated;

-- 5. Allow OWNER ONLY to delete private member photos from member-photos bucket
--    (protects branding/* objects from accidental member photo cleanup)
DROP POLICY IF EXISTS "member_photos_owner_delete" ON storage.objects;

CREATE POLICY "member_photos_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'member-photos'
    AND public.current_user_role() = 'owner'
    AND (storage.foldername(name))[1] IN ('gym', 'boxing', 'karate')
  );
