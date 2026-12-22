-- =============================================================================
-- 002 — Harden trigger search_path and revoke anon/public EXECUTE on RPCs
-- =============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_user_section() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_access_section(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.freeze_member(UUID, TEXT, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.unfreeze_member(UUID, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_pos_sale(TEXT, TEXT, UUID, TEXT, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_profit_loss_summary(DATE, DATE, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_section() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_section(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.freeze_member(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unfreeze_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_pos_sale(TEXT, TEXT, UUID, TEXT, JSONB, NUMERIC, NUMERIC, NUMERIC, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_profit_loss_summary(DATE, DATE, TEXT) TO authenticated;
