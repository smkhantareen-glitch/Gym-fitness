-- =============================================================================
-- IronDojo Pro — Optional Seed Data (Plans, Lockers, Supplements)
-- Run AFTER 001_initial_schema.sql in Supabase SQL Editor.
-- =============================================================================

-- Default Plans across Gym, Boxing, and Karate
INSERT INTO public.plans (section, name, duration_type, duration_days, price, admission_fee, pt_addon_fee)
VALUES
  ('gym', 'Gym Monthly Standard', 'monthly', 30, 4500, 2000, 6000),
  ('gym', 'Gym Quarterly Pro', 'quarterly', 90, 12000, 1500, 15000),
  ('gym', 'Gym Annual VIP', 'annual', 365, 42000, 0, 50000),
  ('boxing', 'Boxing Monthly Ring Pass', 'monthly', 30, 5500, 2500, 7500),
  ('boxing', 'Boxing Quarterly Fighter', 'quarterly', 90, 15000, 2000, 18000),
  ('boxing', 'Boxing Annual Champion', 'annual', 365, 52000, 0, 60000),
  ('karate', 'Karate Monthly Dojo', 'monthly', 30, 4000, 1500, 5000),
  ('karate', 'Karate Quarterly Belt Prep', 'quarterly', 90, 10800, 1000, 13000),
  ('karate', 'Karate Annual Black Belt', 'annual', 365, 38000, 0, 45000)
ON CONFLICT DO NOTHING;

-- Default Lockers (12 per section)
INSERT INTO public.lockers (locker_number, section, status, monthly_fee)
SELECT 'G-' || LPAD(n::TEXT, 2, '0'), 'gym', 'available', 500 FROM generate_series(1, 12) AS n
UNION ALL
SELECT 'B-' || LPAD(n::TEXT, 2, '0'), 'boxing', 'available', 500 FROM generate_series(1, 12) AS n
UNION ALL
SELECT 'K-' || LPAD(n::TEXT, 2, '0'), 'karate', 'available', 500 FROM generate_series(1, 12) AS n
ON CONFLICT (section, locker_number) DO NOTHING;

-- Sample Supplements & Gear Products
INSERT INTO public.supplements_products (sku, name, category, section, price, cost_price, stock_qty, low_stock_threshold)
VALUES
  ('SUP-WHEY-01', 'Gold Whey Isolate 2kg', 'Protein', 'gym', 16500, 13000, 14, 4),
  ('SUP-CREA-02', 'Creatine Monohydrate 300g', 'Performance', 'gym', 4800, 3400, 22, 5),
  ('SUP-PRE-03', 'Nitro Pre-Workout 30 Serv', 'Pre-Workout', 'gym', 5900, 4100, 12, 4),
  ('SUP-BCAA-04', 'Hydra BCAA Electrolytes', 'Recovery', 'gym', 4200, 2900, 18, 5),
  ('BOX-GLV-01', 'Pro Leather Boxing Gloves 14oz', 'Gear', 'boxing', 7500, 5200, 10, 3),
  ('BOX-WRP-02', '4.5m Cotton Hand Wraps (Pair)', 'Gear', 'boxing', 1200, 650, 35, 8),
  ('BOX-GRD-03', 'Dual-Layer Mouthguard', 'Safety', 'boxing', 950, 450, 28, 6),
  ('KAR-GI-01', 'Heavyweight Karate Gi Uniform', 'Apparel', 'karate', 6800, 4500, 15, 4),
  ('KAR-BLT-02', 'Cotton Obi Ranking Belt', 'Apparel', 'karate', 850, 400, 40, 10)
ON CONFLICT (sku) DO NOTHING;

-- =============================================================================
-- PROMOTING USERS AFTER CREATING THEM IN SUPABASE AUTH -> USERS
-- Replace the UUIDs and emails below with your created auth.users IDs:
-- =============================================================================
-- INSERT INTO public.profiles (id, email, full_name, role, assigned_section)
-- VALUES
--   ('00000000-0000-0000-0000-000000000001', 'owner@irondojo.com', 'Club Owner', 'owner', NULL),
--   ('00000000-0000-0000-0000-000000000002', 'gym.staff@irondojo.com', 'Gym Desk Staff', 'staff', 'gym'),
--   ('00000000-0000-0000-0000-000000000003', 'boxing.staff@irondojo.com', 'Boxing Coach Desk', 'staff', 'boxing'),
--   ('00000000-0000-0000-0000-000000000004', 'karate.staff@irondojo.com', 'Karate Sensei Desk', 'staff', 'karate')
-- ON CONFLICT (id) DO UPDATE
-- SET role = EXCLUDED.role, assigned_section = EXCLUDED.assigned_section;
