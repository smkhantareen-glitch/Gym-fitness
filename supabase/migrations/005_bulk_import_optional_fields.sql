-- =============================================================================
-- 005 — Bulk Excel Import Support: Optional Phone & Legacy Member Columns
--   1. Allow NULL in public.members.phone so blank-phone rows import cleanly.
--   2. Drop any full-column UNIQUE constraint/index on public.members(phone) if
--      present so multiple NULL or blank-phone rows never collide; keep a
--      partial non-unique lookup index ignoring NULL/blank values.
--   3. Add clean optional columns:
--        - father_name    TEXT
--        - join_date      DATE
--        - monthly_fee    NUMERIC(12, 2)
--        - payment_status TEXT CHECK (payment_status IN ('paid', 'pending'))
--   All existing RLS policies (including 003 & 004 owner-only DELETE) remain
--   completely intact and automatically govern these columns.
-- =============================================================================

-- 1. Make phone optional (nullable)
ALTER TABLE public.members
  ALTER COLUMN phone DROP NOT NULL;

-- 2. Ensure no full-column UNIQUE constraint or UNIQUE index exists solely on phone
--    (so multiple rows with NULL or empty phone never collide)
DO $$
DECLARE
  v_con TEXT;
  v_idx TEXT;
BEGIN
  FOR v_con IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'members'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) ~* 'UNIQUE\s*\(\s*phone\s*\)'
  LOOP
    EXECUTE format('ALTER TABLE public.members DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;

  FOR v_idx IN
    SELECT i.relname
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace nsp ON nsp.oid = t.relnamespace
    WHERE nsp.nspname = 'public'
      AND t.relname = 'members'
      AND ix.indisunique = TRUE
      AND ix.indpred IS NULL
      AND pg_get_indexdef(i.oid) ~* '\(\s*phone\s*\)'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', v_idx);
  END LOOP;
END
$$;

-- Keep fast lookup index on non-empty phones
CREATE INDEX IF NOT EXISTS idx_members_phone_nonempty
  ON public.members (phone)
  WHERE phone IS NOT NULL AND btrim(phone) <> '';

-- 3. Add optional columns for legacy Excel imports
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS father_name TEXT,
  ADD COLUMN IF NOT EXISTS join_date DATE,
  ADD COLUMN IF NOT EXISTS monthly_fee NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS payment_status TEXT;

-- Add safe CHECK constraints (idempotent)
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_monthly_fee_check;
ALTER TABLE public.members
  ADD CONSTRAINT members_monthly_fee_check
  CHECK (monthly_fee IS NULL OR monthly_fee >= 0);

ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_payment_status_check;
ALTER TABLE public.members
  ADD CONSTRAINT members_payment_status_check
  CHECK (payment_status IS NULL OR payment_status IN ('paid', 'pending'));
