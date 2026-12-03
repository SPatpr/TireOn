-- RLS cégizoláció javítások (2026-11-28 audit alapján)
--
--  K1  KRITIKUS: cég nélküli profil (minden friss regisztráció) bármely céghez
--      csatlakozhatott tetszőleges szerepkörrel (`UPDATE profiles SET company_id`).
--  K1b KRITIKUS: bármely user törölhette a saját profilját, majd újra beszúrhatta
--      tetszőleges céggel / szerepkörrel (signup_upsert_profiles = ALL).
--  K2  cég nélküli user az összes céget látta (companies SELECT … IS NULL ág).
--  K3  mérés / abroncsesemény rögzíthető volt idegen cég abroncsára (tire_id).
--  K4  cég beszúrása anon-ként is nyitott; előfizetés beszúrható bármely
--      előfizetés nélküli céghez.
--
--  Új cég regisztrálása ezentúl CSAK a signup_create_company() RPC-n át megy
--  (cég + free előfizetés + owner profil atomikusan). Dolgozó céghez kötése
--  továbbra is az invite-employee Edge Function-nel (service role).
--  Meglévő cégekre/profilokra nincs hatás: nincs cég nélküli profil, a meglévő
--  sorok nem változnak, csak az új beszúrások/módosítások ellenőrzése szigorodik.

-- ── K1 / K1b: profiles szabályok ────────────────────────────────────────────
DROP POLICY IF EXISTS signup_upsert_profiles ON public.profiles;

-- saját profil olvasása (cég nélkül is – a Cégtársak elérése szabály ezt nem fedi)
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

-- saját profil beszúrása csak "üresen" (tartalék, ha a handle_new_user nem hozta létre)
CREATE POLICY profiles_insert_own_blank ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid())
              AND company_id IS NULL
              AND role = 'driver'::user_role
              AND COALESCE(status, 'active') = 'active');
-- Saját profil TÖRLÉSE kliensből nem engedélyezett (nincs rá szabály).

-- ── K1: a jogosultság-trigger INSERT-re is, és nincs több „cég nélkül szabad” ág
CREATE OR REPLACE FUNCTION public.prevent_profile_priv_escalation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor      uuid := auth.uid();
  v_actor_rank integer;
  v_actor_comp integer;
  v_signup     text := current_setting('app.signup_company', true);
BEGIN
  -- Szerver-oldali (service_role / cron / Edge Function) művelet
  IF v_actor IS NULL THEN
    RETURN NEW;
  END IF;

  -- Kliens általi beszúrás: csak üres (cég nélküli, driver) saját profil,
  -- kivéve a signup_create_company() RPC-t
  IF TG_OP = 'INSERT' THEN
    IF NEW.company_id IS NOT NULL
       AND v_signup IS DISTINCT FROM NEW.company_id::text THEN
      RAISE EXCEPTION 'Céghez csatlakozni csak meghívóval vagy új cég regisztrálásával lehet!';
    END IF;
    IF NEW.company_id IS NULL AND NEW.role IS DISTINCT FROM 'driver'::user_role THEN
      RAISE EXCEPTION 'A szerepkört nem állíthatod be magadnak!';
    END IF;
    RETURN NEW;
  END IF;

  -- Csak a szerepkör, a cég vagy a státusz változása érdekes
  IF NEW.role IS NOT DISTINCT FROM OLD.role
     AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id
     AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Státusz: a saját fiókodét nem, másét csak a nálad alacsonyabb rangúnál
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.id = v_actor THEN
      RAISE EXCEPTION 'A saját státuszodat nem módosíthatod!';
    END IF;
    SELECT company_id, public.role_rank(role) INTO v_actor_comp, v_actor_rank
    FROM profiles WHERE id = v_actor;
    IF v_actor_comp IS NULL OR v_actor_comp IS DISTINCT FROM OLD.company_id
       OR public.role_rank(OLD.role) >= v_actor_rank THEN
      RAISE EXCEPTION 'Csak a nálad alacsonyabb szintű munkatárs státuszát módosíthatod!';
    END IF;
    IF NEW.role IS NOT DISTINCT FROM OLD.role
       AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Cég nélküli profil: céget / szerepkört CSAK a regisztrációs RPC adhat
  IF OLD.company_id IS NULL THEN
    IF NEW.company_id IS NOT NULL
       AND v_signup IS NOT DISTINCT FROM NEW.company_id::text THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Céghez csatlakozni csak meghívóval vagy új cég regisztrálásával lehet!';
  END IF;

  -- A tulajdonos-átadás dedikált úton történik (az állítja be ezt a jelzőt)
  IF current_setting('app.allow_owner_transfer', true) = 'on' THEN
    RETURN NEW;
  END IF;

  SELECT company_id, public.role_rank(role) INTO v_actor_comp, v_actor_rank
  FROM profiles WHERE id = v_actor;

  IF v_actor_comp IS NULL OR v_actor_comp <> OLD.company_id THEN
    RAISE EXCEPTION 'Csak a saját céged tagjainak szerepkörét módosíthatod!';
  END IF;

  -- Cégek közti mozgatás nem megengedett
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'A cég módosítása nem engedélyezett!';
  END IF;

  -- Saját szerepkör módosítása tilos (önmagad előléptetése)
  IF NEW.id = v_actor THEN
    RAISE EXCEPTION 'A saját szerepkörödet nem módosíthatod!';
  END IF;

  -- Csak nálad alacsonyabb rangú embert, és csak nálad alacsonyabb rangra
  IF public.role_rank(OLD.role) >= v_actor_rank THEN
    RAISE EXCEPTION 'Nem módosíthatod a veled azonos vagy magasabb szintű munkatárs szerepkörét!';
  END IF;
  IF public.role_rank(NEW.role) >= v_actor_rank THEN
    RAISE EXCEPTION 'Nem adhatsz a sajátoddal azonos vagy magasabb szerepkört!';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_profiles_priv_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_priv_escalation
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_priv_escalation();

-- ── Regisztrációs RPC: cég + free előfizetés + owner profil egy tranzakcióban ─
CREATE OR REPLACE FUNCTION public.signup_create_company(
  p_company_name text,
  p_tax_id       text,
  p_full_name    text DEFAULT NULL
) RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_company integer;
  v_cur     integer;
  v_exists  boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Nem vagy bejelentkezve!';
  END IF;
  IF NULLIF(btrim(p_company_name), '') IS NULL OR NULLIF(btrim(p_tax_id), '') IS NULL THEN
    RAISE EXCEPTION 'A cégnév és az adószám megadása kötelező!';
  END IF;

  SELECT true, company_id INTO v_exists, v_cur FROM profiles WHERE id = v_uid FOR UPDATE;
  IF v_cur IS NOT NULL THEN
    RAISE EXCEPTION 'A fiókod már egy céghez tartozik!';
  END IF;

  INSERT INTO companies (official_name, tax_id)
  VALUES (btrim(p_company_name), btrim(p_tax_id))
  RETURNING id INTO v_company;

  INSERT INTO subscriptions (company_id, plan_id, status, current_period_end)
  VALUES (v_company, 'free', 'active', now() + interval '30 days');

  PERFORM set_config('app.signup_company', v_company::text, true);
  IF v_exists THEN
    UPDATE profiles
       SET company_id = v_company,
           role       = 'owner',
           full_name  = COALESCE(NULLIF(btrim(p_full_name), ''), full_name)
     WHERE id = v_uid;
  ELSE
    INSERT INTO profiles (id, company_id, role, status, full_name)
    VALUES (v_uid, v_company, 'owner', 'active',
            COALESCE(NULLIF(btrim(p_full_name), ''), 'Új Felhasználó'));
  END IF;
  PERFORM set_config('app.signup_company', '', true);

  RETURN v_company;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.signup_create_company(text, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.signup_create_company(text, text, text) TO authenticated, service_role;

-- ── K2 / K4: companies + subscriptions ──────────────────────────────────────
ALTER POLICY companies_select_own_or_signup ON public.companies
  USING (id = public.current_company_id());
ALTER POLICY companies_select_own_or_signup ON public.companies RENAME TO companies_select_own;

DROP POLICY IF EXISTS signup_insert_companies     ON public.companies;
DROP POLICY IF EXISTS subscriptions_insert_signup ON public.subscriptions;

-- ── K3: mérés / abroncsesemény csak saját cég abroncsára ───────────────────
CREATE OR REPLACE FUNCTION public.tire_in_my_company(p_tire_id integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p_tire_id IS NULL
      OR EXISTS (SELECT 1 FROM tires t
                 WHERE t.id = p_tire_id AND t.company_id = public.current_company_id());
$function$;

REVOKE EXECUTE ON FUNCTION public.tire_in_my_company(integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.tire_in_my_company(integer) TO authenticated, service_role;

ALTER POLICY inspections_insert_own ON public.inspections
  WITH CHECK (can_see_vehicle(vehicle_id)
              AND user_id = (SELECT auth.uid())
              AND public.tire_in_my_company(tire_id));

ALTER POLICY "Cégtagok rögzíthetnek abroncseseményt" ON public.tire_history
  WITH CHECK ((EXISTS (SELECT 1
                         FROM vehicles v
                         JOIN profiles p ON p.company_id = v.company_id
                        WHERE v.id = tire_history.vehicle_id
                          AND p.id = (SELECT auth.uid())))
              AND performed_by = (SELECT auth.uid())
              AND public.tire_in_my_company(tire_id));
