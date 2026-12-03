-- Security Advisor javítások (2026-11-28 riport alapján)
--  S1: generate_report – inaktív fiók ne készíthessen jelentést
--  S2: transfer_ownership – csak aktív munkatárs lehet új tulajdonos
--  S3: search_path rögzítése a 3 tiszta (nem DEFINER) segédfüggvényen
--  S4: anon / PUBLIC EXECUTE megvonása a SECURITY DEFINER segédfüggvényekről,
--      a trigger-függvényeket pedig a kliens egyáltalán ne hívhassa RPC-ként.
--      Az anon-ra is vonatkozó 3 RLS-szabály TO authenticated lesz, hogy
--      bejelentkezés nélkül ne "permission denied for function" hibát adjon.
--  Info: inspection_submissions szándékosan szabály nélküli (deny-all) → COMMENT

-- ── S1 ───────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.generate_report(p_cadence text DEFAULT 'weekly'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_company integer;
  v_role    user_role;
  v_status  text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;
  IF p_cadence NOT IN ('daily','weekly','monthly') THEN
    RAISE EXCEPTION 'Ismeretlen ütem: % (daily | weekly | monthly)', p_cadence;
  END IF;

  SELECT company_id, role, status::text INTO v_company, v_role, v_status
  FROM profiles WHERE id = v_uid;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;
  IF v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'A fiókod inaktív, jelentést nem készíthetsz.';
  END IF;
  IF v_role NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Jelentést csak a cégvezetés készíthet!';
  END IF;

  RETURN public.generate_report_for(v_company, p_cadence, 'manual', v_uid);
END;
$function$;

-- ── S2 ───────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.transfer_ownership(p_new_owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_comp  integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;

  SELECT company_id INTO v_comp FROM profiles
  WHERE id = v_actor AND role = 'owner';
  IF v_comp IS NULL THEN
    RAISE EXCEPTION 'Csak a jelenlegi tulajdonos adhatja át a tulajdonjogot!';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_new_owner AND company_id = v_comp) THEN
    RAISE EXCEPTION 'Az új tulajdonos nem a céged tagja!';
  END IF;
  IF p_new_owner = v_actor THEN
    RAISE EXCEPTION 'Már te vagy a tulajdonos.';
  END IF;
  IF EXISTS (SELECT 1 FROM profiles
             WHERE id = p_new_owner AND status::text IS DISTINCT FROM 'active') THEN
    RAISE EXCEPTION 'Inaktív munkatársnak nem adhatod át a tulajdonjogot!';
  END IF;

  PERFORM set_config('app.allow_owner_transfer', 'on', true);
  UPDATE profiles SET role = 'admin' WHERE id = v_actor;
  UPDATE profiles SET role = 'owner' WHERE id = p_new_owner;
  PERFORM set_config('app.allow_owner_transfer', 'off', true);
END;
$function$;

-- ── S3 ───────────────────────────────────────────────────────────────────────
ALTER FUNCTION public.role_rank(user_role)                         SET search_path = public;
ALTER FUNCTION public.tire_wear_status(text, numeric, numeric)     SET search_path = public;
ALTER FUNCTION public.report_period(text, timestamp with time zone) SET search_path = public;

-- ── S4: RLS-szabályok csak bejelentkezett usernek ───────────────────────────
ALTER POLICY dv_insert_scope           ON public.driver_vehicles TO authenticated;
ALTER POLICY inspections_select_scope  ON public.inspections     TO authenticated;
ALTER POLICY tire_history_select_scope ON public.tire_history    TO authenticated;

-- ── S4: RLS-segédfüggvények – csak authenticated (+ service_role) ───────────
DO $$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.can_manage_vehicle(integer)',
    'public.can_manage_vehicle_row(integer, integer)',
    'public.can_see_vehicle(integer)',
    'public.can_see_vehicle_row(integer, integer)',
    'public.can_view_warehouse()',
    'public.current_company_id()',
    'public.get_my_company_id()',
    'public.get_my_role()',
    'public.has_vehicle_scope()',
    'public.is_company_owner()',
    'public.my_rank()'
  ]::regprocedure[] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT  EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- ── S4: trigger-függvények – RPC-ként senki ne hívhassa ─────────────────────
-- (A trigger futtatásakor nincs EXECUTE-ellenőrzés, csak létrehozáskor.)
REVOKE EXECUTE ON FUNCTION public.handle_new_user()     FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_tire_company_id() FROM PUBLIC, anon, authenticated;

-- ── Info ────────────────────────────────────────────────────────────────────
COMMENT ON TABLE public.inspection_submissions IS
  'Idempotencia-napló a save_inspection RPC-hez. RLS bekapcsolva, szándékosan szabály nélküli (deny-all): csak a SECURITY DEFINER save_inspection éri el.';
