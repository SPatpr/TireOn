-- IDEIGLENES segédfüggvény: a service kulcs Vaultba írása anélkül, hogy a
-- kulcs bármilyen naplóban/átiratban megjelenne. A használat után DROP-oljuk.
CREATE OR REPLACE FUNCTION public.set_edge_service_key(p_key text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_existing uuid;
BEGIN
  SELECT id INTO v_existing FROM vault.secrets WHERE name = 'edge_service_key';
  IF v_existing IS NULL THEN
    PERFORM vault.create_secret(p_key, 'edge_service_key',
      'Service role kulcs a pg_cron → Edge Function hívásokhoz (send-report-email)');
  ELSE
    PERFORM vault.update_secret(v_existing, p_key);
  END IF;
  RETURN 'ok';
END;
$fn$;

REVOKE ALL ON FUNCTION public.set_edge_service_key(text) FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.set_edge_service_key(text) TO service_role;