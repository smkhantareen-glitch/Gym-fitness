-- =============================================================================
-- IronDojo Pro — Gym, Boxing & Karate Management Schema (PostgreSQL / Supabase)
-- Optimized for 4,000+ members, strict Role & Section RLS, Offline Sync UUIDs
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- -----------------------------------------------------------------------------
-- 1. PROFILES (Linked to Supabase Auth)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')) DEFAULT 'staff',
  assigned_section TEXT CHECK (assigned_section IN ('gym', 'boxing', 'karate')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT staff_must_have_section CHECK (
    (role = 'owner') OR (role = 'staff' AND assigned_section IS NOT NULL)
  )
);

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.current_user_section()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT assigned_section FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.can_access_section(target_section TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_active = TRUE
      AND (
        p.role = 'owner'
        OR (p.role = 'staff' AND p.assigned_section = target_section)
      )
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. BRANDING SETTINGS (Singleton id = 1)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branding_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  gym_name TEXT NOT NULL DEFAULT 'IronDojo Athletic Club',
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#6366f1',
  receipt_footer TEXT NOT NULL DEFAULT 'Thank you for training with us! Stay strong, stay disciplined.',
  address TEXT NOT NULL DEFAULT '120 Fitness Boulevard, Main Commercial Area',
  phone TEXT NOT NULL DEFAULT '+92 300 0000000',
  currency_symbol TEXT NOT NULL DEFAULT 'Rs.',
  whatsapp_country_code TEXT NOT NULL DEFAULT '92',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.branding_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. MEMBERSHIP PLANS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  name TEXT NOT NULL,
  duration_type TEXT NOT NULL CHECK (duration_type IN ('monthly', 'quarterly', 'annual')),
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  admission_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (admission_fee >= 0),
  pt_addon_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (pt_addon_fee >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plans_section_active ON public.plans (section, is_active);

-- -----------------------------------------------------------------------------
-- 4. MEMBERS (Indexed for 4,000+ records with pg_trgm fast server-side search)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_code TEXT NOT NULL UNIQUE,
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  gender TEXT CHECK (gender IN ('male', 'female', 'other')) DEFAULT 'male',
  dob DATE,
  address TEXT,
  emergency_contact TEXT,
  photo_url TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'frozen', 'expired')) DEFAULT 'active',
  current_plan_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  plan_name TEXT,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '30 days')::DATE,
  frozen_at DATE,
  frozen_days INTEGER NOT NULL DEFAULT 0 CHECK (frozen_days >= 0),
  freeze_reason TEXT,
  total_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_fee >= 0),
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (due_amount >= 0),
  has_pt_addon BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  client_sync_id UUID UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_members_section_status_end ON public.members (section, status, end_date);
CREATE INDEX IF NOT EXISTS idx_members_section_created ON public.members (section, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_members_phone ON public.members (phone);
CREATE INDEX IF NOT EXISTS idx_members_code ON public.members (member_code);
CREATE INDEX IF NOT EXISTS idx_members_name_trgm ON public.members USING GIN (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_members_phone_trgm ON public.members USING GIN (phone gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_members_code_trgm ON public.members USING GIN (member_code gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- 5. MEMBER FREEZE LOGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_freeze_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  frozen_at DATE NOT NULL,
  unfrozen_at DATE,
  days_frozen INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  performed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  client_sync_id UUID UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_freeze_logs_member ON public.member_freeze_logs (member_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. FEE PAYMENTS & RECEIPTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no TEXT NOT NULL UNIQUE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  plan_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  plan_name TEXT,
  plan_fee NUMERIC(12, 2) NOT NULL DEFAULT 0,
  admission_fee NUMERIC(12, 2) NOT NULL DEFAULT 0,
  pt_addon_fee NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0,
  due_after NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'card', 'bank_transfer', 'mobile_wallet')) DEFAULT 'cash',
  notes TEXT,
  collected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  client_sync_id UUID UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_section_paid_at ON public.payments (section, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_member ON public.payments (member_id, paid_at DESC);

-- -----------------------------------------------------------------------------
-- 7. MANUAL ATTENDANCE (Duplicate-safe via client_sync_id UUID)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  check_in_date DATE NOT NULL DEFAULT CURRENT_DATE,
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  marked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status_snapshot TEXT NOT NULL,
  due_snapshot NUMERIC(12, 2) NOT NULL DEFAULT 0,
  client_sync_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_section_date ON public.attendance (section, check_in_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_member_date ON public.attendance (member_id, check_in_date DESC);

-- -----------------------------------------------------------------------------
-- 8. LOCKERS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lockers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  locker_number TEXT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  status TEXT NOT NULL CHECK (status IN ('available', 'assigned', 'maintenance')) DEFAULT 'available',
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  monthly_fee NUMERIC(12, 2) NOT NULL DEFAULT 500,
  assigned_at DATE,
  expires_at DATE,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (section, locker_number)
);

CREATE INDEX IF NOT EXISTS idx_lockers_section_status ON public.lockers (section, status);

-- -----------------------------------------------------------------------------
-- 9. SUPPLEMENTS & POS INVENTORY / SALES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.supplements_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Protein',
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')) DEFAULT 'gym',
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 5,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pos_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no TEXT NOT NULL UNIQUE,
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate')),
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
  items JSONB NOT NULL,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'card', 'bank_transfer', 'mobile_wallet')) DEFAULT 'cash',
  sold_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sold_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  client_sync_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_sales_section_sold_at ON public.pos_sales (section, sold_at DESC);

-- -----------------------------------------------------------------------------
-- 10. EXPENSES (Owner-Only!)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section TEXT NOT NULL CHECK (section IN ('gym', 'boxing', 'karate', 'shared')),
  category TEXT NOT NULL CHECK (
    category IN ('rent', 'electricity', 'trainer_salary', 'maintenance', 'equipment', 'marketing', 'other')
  ),
  title TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'card', 'bank_transfer', 'mobile_wallet')) DEFAULT 'cash',
  notes TEXT,
  recorded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  client_sync_id UUID UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date_section ON public.expenses (expense_date DESC, section);

-- -----------------------------------------------------------------------------
-- 11. AUTOMATIC UPDATED_AT TRIGGERS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at BEFORE UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_plans_updated_at ON public.plans;
CREATE TRIGGER trg_plans_updated_at BEFORE UPDATE ON public.plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_lockers_updated_at ON public.lockers;
CREATE TRIGGER trg_lockers_updated_at BEFORE UPDATE ON public.lockers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.supplements_products;
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.supplements_products FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 12. ATOMIC RPCs (Freeze/Unfreeze, POS Stock Deduction, Owner P&L)
-- -----------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.unfreeze_member(
  p_member_id UUID,
  p_client_sync_id UUID DEFAULT gen_random_uuid()
)
RETURNS public.members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.members;
  v_days INTEGER;
BEGIN
  SELECT * INTO v_member FROM public.members WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found';
  END IF;
  IF NOT public.can_access_section(v_member.section) THEN
    RAISE EXCEPTION 'Access denied for section %', v_member.section;
  END IF;
  IF v_member.status <> 'frozen' THEN
    RETURN v_member;
  END IF;

  v_days := GREATEST(0, CURRENT_DATE - COALESCE(v_member.frozen_at, CURRENT_DATE));

  UPDATE public.members
  SET status = CASE WHEN (end_date + v_days) >= CURRENT_DATE THEN 'active' ELSE 'expired' END,
      end_date = end_date + v_days,
      frozen_days = frozen_days + v_days,
      frozen_at = NULL,
      freeze_reason = NULL
  WHERE id = p_member_id
  RETURNING * INTO v_member;

  UPDATE public.member_freeze_logs
  SET unfrozen_at = CURRENT_DATE,
      days_frozen = v_days
  WHERE id = (
    SELECT id FROM public.member_freeze_logs
    WHERE member_id = p_member_id AND unfrozen_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  );

  RETURN v_member;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_pos_sale(
  p_receipt_no TEXT,
  p_section TEXT,
  p_member_id UUID,
  p_customer_name TEXT,
  p_items JSONB,
  p_subtotal NUMERIC,
  p_discount NUMERIC,
  p_total_amount NUMERIC,
  p_payment_method TEXT,
  p_client_sync_id UUID
)
RETURNS public.pos_sales
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.pos_sales;
  v_sale public.pos_sales;
  v_item JSONB;
  v_product_id UUID;
  v_qty INTEGER;
  v_stock INTEGER;
BEGIN
  IF NOT public.can_access_section(p_section) THEN
    RAISE EXCEPTION 'Access denied for section %', p_section;
  END IF;

  -- Duplicate-safe idempotency check
  SELECT * INTO v_existing FROM public.pos_sales WHERE client_sync_id = p_client_sync_id;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  -- Deduct stock atomically for every cart item
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item->>'product_id')::UUID;
    v_qty := (v_item->>'qty')::INTEGER;

    SELECT stock_qty INTO v_stock FROM public.supplements_products WHERE id = v_product_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_product_id;
    END IF;
    IF v_stock < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for product % (available: %, requested: %)', v_product_id, v_stock, v_qty;
    END IF;

    UPDATE public.supplements_products
    SET stock_qty = stock_qty - v_qty
    WHERE id = v_product_id;
  END LOOP;

  INSERT INTO public.pos_sales (
    receipt_no, section, member_id, customer_name, items,
    subtotal, discount, total_amount, payment_method, sold_by, client_sync_id
  )
  VALUES (
    p_receipt_no, p_section, p_member_id, COALESCE(NULLIF(p_customer_name, ''), 'Walk-in Customer'),
    p_items, p_subtotal, p_discount, p_total_amount, p_payment_method, auth.uid(), p_client_sync_id
  )
  RETURNING * INTO v_sale;

  RETURN v_sale;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_profit_loss_summary(
  p_month_start DATE,
  p_month_end DATE,
  p_section TEXT DEFAULT 'all'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fee_revenue NUMERIC := 0;
  v_pos_revenue NUMERIC := 0;
  v_expenses NUMERIC := 0;
BEGIN
  IF public.current_user_role() <> 'owner' THEN
    RAISE EXCEPTION 'Only Owner can access Profit/Loss reports';
  END IF;

  SELECT COALESCE(SUM(amount_paid), 0) INTO v_fee_revenue
  FROM public.payments
  WHERE paid_at::DATE BETWEEN p_month_start AND p_month_end
    AND (p_section = 'all' OR section = p_section);

  SELECT COALESCE(SUM(total_amount), 0) INTO v_pos_revenue
  FROM public.pos_sales
  WHERE sold_at::DATE BETWEEN p_month_start AND p_month_end
    AND (p_section = 'all' OR section = p_section);

  SELECT COALESCE(SUM(amount), 0) INTO v_expenses
  FROM public.expenses
  WHERE expense_date BETWEEN p_month_start AND p_month_end
    AND (p_section = 'all' OR section = p_section);

  RETURN jsonb_build_object(
    'fee_revenue', v_fee_revenue,
    'pos_revenue', v_pos_revenue,
    'total_revenue', v_fee_revenue + v_pos_revenue,
    'total_expenses', v_expenses,
    'net_profit', (v_fee_revenue + v_pos_revenue) - v_expenses
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 13. ROW-LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branding_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_freeze_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lockers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplements_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- Profiles: users read own profile; owner manages all profiles
CREATE POLICY "profiles_select_self_or_owner" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.current_user_role() = 'owner');

CREATE POLICY "profiles_owner_manage" ON public.profiles
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'owner')
  WITH CHECK (public.current_user_role() = 'owner');

-- Branding Settings: all staff read, only owner updates
CREATE POLICY "branding_read_all_authenticated" ON public.branding_settings
  FOR SELECT TO authenticated
  USING (TRUE);

CREATE POLICY "branding_owner_write" ON public.branding_settings
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'owner')
  WITH CHECK (public.current_user_role() = 'owner');

-- Plans: section-scoped read/write
CREATE POLICY "plans_section_access" ON public.plans
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Members: section-scoped read/write (Owner sees all 3; Staff locked to assigned section)
CREATE POLICY "members_section_access" ON public.members
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Freeze logs
CREATE POLICY "freeze_logs_section_access" ON public.member_freeze_logs
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Payments
CREATE POLICY "payments_section_access" ON public.payments
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Attendance
CREATE POLICY "attendance_section_access" ON public.attendance
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Lockers
CREATE POLICY "lockers_section_access" ON public.lockers
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Supplements & POS Products
CREATE POLICY "products_section_access" ON public.supplements_products
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- POS Sales
CREATE POLICY "pos_sales_section_access" ON public.pos_sales
  FOR ALL TO authenticated
  USING (public.can_access_section(section))
  WITH CHECK (public.can_access_section(section));

-- Expenses: OWNER ONLY
CREATE POLICY "expenses_owner_only" ON public.expenses
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'owner')
  WITH CHECK (public.current_user_role() = 'owner');

-- -----------------------------------------------------------------------------
-- 14. SUPABASE STORAGE BUCKET: member-photos
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'member-photos',
  'member-photos',
  TRUE,
  524288,
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "member_photos_public_read" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'member-photos');

CREATE POLICY "member_photos_staff_upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'member-photos'
    AND (
      public.current_user_role() = 'owner'
      OR (storage.foldername(name))[1] = public.current_user_section()
    )
  );

CREATE POLICY "member_photos_staff_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'member-photos'
    AND (
      public.current_user_role() = 'owner'
      OR (storage.foldername(name))[1] = public.current_user_section()
    )
  );
