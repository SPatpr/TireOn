-- =============================================================
-- FOTÓTÁROLÓK BIZTONSÁGA (FIX-76, FIX-77) – user döntése 2026-11-28
--
-- FIX-76 – avatars (1A):
--   Eddig az olvasási szabály a public szerepre szólt, így az app anon
--   kulcsával a tároló kilistázható volt (a mappanevek felhasználó-
--   azonosítók), a feltöltés pedig csak a bucketet nézte, a mappát nem.
--   Most: a profilkép LINKJE továbbra is mindenkinek megnyílik (a bucket
--   publikus, a nyilvános URL nem használ RLS-t), de listázni, feltölteni,
--   cserélni és törölni csak a SAJÁT mappában (<uid>/...) lehet.
--
-- FIX-77 – tire-damages (2A):
--   A sérülésfotók tárolója privát lesz. Olvasni a feltöltő CÉGÉNEK
--   bejelentkezett felhasználói tudnak (időkorlátos, aláírt linkkel).
--   A fájl útvonala <feltöltő uid>/<jármű>_<gumi>_<idő>.jpg, ezért a cég a
--   feltöltő profiljából jön. Az app ettől kezdve az ÚTVONALAT menti a
--   tires.damage_image_url mezőbe (nem nyilvános linket). Élesben 0 ilyen
--   sor volt, átalakítani nem kell.
--   Mellékhatás: a SELECT szabály miatt a törlés is működik (eddig a
--   DELETE szabály ellenére üres választ adott).
-- =============================================================

-- ── FIX-76: avatars – csak a saját mappa ─────────────────────────
DROP POLICY IF EXISTS "Avatarok olvasása" ON storage.objects;
DROP POLICY IF EXISTS "Avatar feltöltés engedélyezése" ON storage.objects;
DROP POLICY IF EXISTS "Saját avatar frissítése" ON storage.objects;
DROP POLICY IF EXISTS avatars_select_own ON storage.objects;
DROP POLICY IF EXISTS avatars_insert_own ON storage.objects;
DROP POLICY IF EXISTS avatars_update_own ON storage.objects;
DROP POLICY IF EXISTS avatars_delete_own ON storage.objects;

-- A SELECT a feltöltéshez is kell (upsert: true), de csak a saját mappára
CREATE POLICY avatars_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY avatars_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY avatars_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY avatars_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ── FIX-77: tire-damages – privát, cégen belül olvasható ──────────
UPDATE storage.buckets SET public = false WHERE id = 'tire-damages';

DROP POLICY IF EXISTS tire_damages_select_company ON storage.objects;
CREATE POLICY tire_damages_select_company ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'tire-damages'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id::text = (storage.foldername(name))[1]
        AND p.company_id = public.get_my_company_id()
    )
  );
-- (A meglévő tire_damages_insert_own és tire_damages_delete_own marad:
--  feltölteni és törölni csak a saját mappában lehet.)
