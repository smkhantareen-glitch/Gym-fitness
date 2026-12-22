-- =============================================================================
-- IronDojo Pro — Clean Seed Data Removal Script (Run Before Client Handover)
-- Removes ONLY the default seed rows inserted by supabase/seed.sql while
-- preserving your schema, RLS policies, branding settings, and staff profiles.
-- =============================================================================

BEGIN;

-- Remove sample supplements & gear products inserted by seed.sql
DELETE FROM public.supplements_products
WHERE sku IN (
  'SUP-WHEY-01', 'SUP-CREA-02', 'SUP-PRE-03', 'SUP-BCAA-04',
  'BOX-GLV-01', 'BOX-WRP-02', 'BOX-GRD-03',
  'KAR-GI-01', 'KAR-BLT-02'
);

-- Remove starter lockers ONLY if they are still unassigned
DELETE FROM public.lockers
WHERE status = 'available'
  AND member_id IS NULL
  AND (
    locker_number ~ '^G-(0[1-9]|1[0-2])$'
    OR locker_number ~ '^B-(0[1-9]|1[0-2])$'
    OR locker_number ~ '^K-(0[1-9]|1[0-2])$'
  );

-- Remove starter plans ONLY if no real members or payments reference them
DELETE FROM public.plans p
WHERE p.name IN (
  'Gym Monthly Standard', 'Gym Quarterly Pro', 'Gym Annual VIP',
  'Boxing Monthly Ring Pass', 'Boxing Quarterly Fighter', 'Boxing Annual Champion',
  'Karate Monthly Dojo', 'Karate Quarterly Belt Prep', 'Karate Annual Black Belt'
)
AND NOT EXISTS (SELECT 1 FROM public.members m WHERE m.current_plan_id = p.id)
AND NOT EXISTS (SELECT 1 FROM public.payments pay WHERE pay.plan_id = p.id);

COMMIT;
