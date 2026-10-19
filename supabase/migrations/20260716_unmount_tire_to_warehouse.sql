-- =============================================================
-- LESZERELÉS RAKTÁRBA (unmount to warehouse) – atomikus RPC
--
-- Egy felszerelt gumit levesz a járműről és visszatesz a raktárba:
--   • vehicle_id = NULL, position = NULL, status = 'stored'
--   • naplózás a tire_history-ba (action 'stock_out', a régi pozícióval)
-- Egy tranzakcióban → ha a napló-írás hibázna, a leszerelés is visszaáll.
--
-- SECURITY INVOKER: az RLS érvényben marad → csak a cégvezetés (a tires
-- UPDATE policy szerint owner/admin/manager) tudja végrehajtani; a 0 sor
-- frissítést (jogosulatlan hívó) explicit ellenőrizzük.
-- =============================================================

CREATE OR REPLACE FUNCTION public.unmount_tire_to_warehouse(
  p_vehicle_id integer,
  p_position   varchar
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tire_id integer;
  v_rows    integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;

  -- A pozícióhoz tartozó FELSZERELT gumi (RLS: csak a saját cég gumija látszik)
  SELECT id INTO v_tire_id
  FROM tires
  WHERE vehicle_id = p_vehicle_id AND position = p_position AND status = 'mounted';
  IF v_tire_id IS NULL THEN
    RAISE EXCEPTION 'Nincs felszerelt gumi ezen a pozíción!';
  END IF;

  -- Leszerelés raktárba
  UPDATE tires
  SET vehicle_id = NULL, position = NULL, status = 'stored'
  WHERE id = v_tire_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'Nincs jogosultságod a gumi leszereléséhez!';
  END IF;

  -- Napló: a járműről, ahonnan levettük (old_position = a régi pozíció)
  INSERT INTO tire_history (tire_id, vehicle_id, action, old_position, performed_by, notes)
  VALUES (v_tire_id, p_vehicle_id, 'stock_out', p_position, auth.uid(), 'Leszerelve raktárba');

  RETURN jsonb_build_object(
    'tire_id', v_tire_id,
    'from_vehicle', p_vehicle_id,
    'from_position', p_position
  );
END;
$$;

REVOKE ALL ON FUNCTION public.unmount_tire_to_warehouse(integer, varchar) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.unmount_tire_to_warehouse(integer, varchar) TO authenticated;
