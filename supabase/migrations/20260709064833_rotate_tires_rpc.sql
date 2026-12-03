-- =============================================================
-- KERÉKFORGATÁS (rotáció / helycsere) – atomikus RPC
--
-- A tires táblán UNIQUE (vehicle_id, position) van, ezért két kerék
-- helycseréje kliens-oldalról nem biztonságos (félbeszakadás esetén
-- inkonzisztens állapot maradna). Ez a függvény egy tranzakcióban:
--   • ÜRES cél-pozíció  → sima áthelyezés (1 UPDATE)
--   • FOGLALT cél       → tiszta helycsere (temp pozícióval, 3 UPDATE)
--   • opcionális p_to_vehicle_id → kamion ↔ pótkocsi közti áthelyezés
--
-- SECURITY INVOKER: az RLS érvényben marad, tehát csak az frissíthet,
-- akinek a tires UPDATE policy engedi (owner/admin/manager, saját cég).
-- Emellett explicit cég-ellenőrzés is fut mindkét járműre.
-- =============================================================

CREATE OR REPLACE FUNCTION public.rotate_tires(
  p_vehicle_id    integer,
  p_from_pos      varchar,
  p_to_pos        varchar,
  p_to_vehicle_id integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_target_vehicle integer := COALESCE(p_to_vehicle_id, p_vehicle_id);
  v_company        integer;
  v_from_id        integer;
  v_to_id          integer;
  v_rows           integer;
  v_temp_pos       varchar;
BEGIN
  -- A hívó cége
  SELECT company_id INTO v_company FROM profiles WHERE id = auth.uid();
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Nincs cég rendelve a fiókhoz!';
  END IF;

  -- Mindkét jármű a hívó cégéhez tartozzon
  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id AND company_id = v_company) THEN
    RAISE EXCEPTION 'A forrás jármű nem a saját cégedhez tartozik!';
  END IF;
  IF v_target_vehicle <> p_vehicle_id AND
     NOT EXISTS (SELECT 1 FROM vehicles WHERE id = v_target_vehicle AND company_id = v_company) THEN
    RAISE EXCEPTION 'A cél jármű nem a saját cégedhez tartozik!';
  END IF;

  IF v_target_vehicle = p_vehicle_id AND p_from_pos = p_to_pos THEN
    RAISE EXCEPTION 'A forrás és a cél pozíció azonos!';
  END IF;

  -- Forrás kerék (kötelező)
  SELECT id INTO v_from_id FROM tires
   WHERE vehicle_id = p_vehicle_id AND position = p_from_pos AND status = 'mounted';
  IF v_from_id IS NULL THEN
    RAISE EXCEPTION 'Nincs felszerelt kerék a forrás pozíción (%)!', p_from_pos;
  END IF;

  -- Cél kerék (ha van → csere, ha nincs → áthelyezés)
  SELECT id INTO v_to_id FROM tires
   WHERE vehicle_id = v_target_vehicle AND position = p_to_pos AND status = 'mounted';

  IF v_to_id IS NULL THEN
    -- ── SIMA ÁTHELYEZÉS ──
    UPDATE tires SET vehicle_id = v_target_vehicle, position = p_to_pos
     WHERE id = v_from_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'Nincs jogosultságod a kerék áthelyezéséhez!';
    END IF;
  ELSE
    -- ── TISZTA HELYCSERE (temp pozícióval, a UNIQUE constraint miatt) ──
    v_temp_pos := '__ROT_' || v_from_id || '__';

    UPDATE tires SET position = v_temp_pos WHERE id = v_from_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'Nincs jogosultságod a kerék áthelyezéséhez!';
    END IF;

    UPDATE tires SET vehicle_id = p_vehicle_id, position = p_from_pos WHERE id = v_to_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'Nincs jogosultságod a csere-kerék áthelyezéséhez!';
    END IF;

    UPDATE tires SET vehicle_id = v_target_vehicle, position = p_to_pos WHERE id = v_from_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'Nincs jogosultságod a kerék áthelyezéséhez!';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'from_id', v_from_id,
    'to_id',   v_to_id,
    'swapped', v_to_id IS NOT NULL
  );
END;
$$;

-- Csak bejelentkezett felhasználók hívhatják
REVOKE ALL ON FUNCTION public.rotate_tires(integer, varchar, varchar, integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.rotate_tires(integer, varchar, varchar, integer) TO authenticated;
