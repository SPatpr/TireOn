-- =============================================================
-- DEMÓ-ADATOK a TireOn Fleet teszteléséhez / bemutatásához
--
-- Alkalmazva: 2026-08-31, a 8-as cégre ("Teszt Kft").
--
-- MIT ÁLLÍT ELŐ?
--   • 13 jármű valódi rendszámmal (5 kamion + 8 pótkocsi)
--   • 64 felszerelt abroncs, teljes pozíciókészlettel
--   • 13 hét mérési előzmény → ebből tud a kopás-predikció dolgozni
--   • szándékosan KÜLÖNBÖZŐ adatfeltöltési fegyelmű sofőrök
--   • raktárkészlet, sérülés-jelentések, kiküldött emlékeztetők
--
-- A TÖRTÉNET (ez teszi bemutathatóvá az appot):
--   Sziladi     – szorgalmas: majdnem minden héten mér, MA is
--                 → magas teljesítés, NEM kap emlékeztetőt
--   Teszt Elek  – 5 hete abbahagyta az adatszolgáltatást
--                 → alacsony teljesítés, felkerül az emlékeztető-listára,
--                   és már kapott is push-értesítéseket (notification_log)
--   Teszt (owner) – alkalmi pótkocsi-ellenőrzéseket végez
--
-- FONTOS FUTTATÁS ELŐTT:
--   A script KIKAPCSOLJA a push-triggert, hogy a tömeges adatbevitel ne
--   küldjön ki több tucat valódi értesítést, majd a végén visszakapcsolja.
--   Ugyanígy a km-delta triggert, hogy a futásteljesítmény ne duplázódjon.
--
-- ÚJRAFUTTATHATÓSÁG:
--   Az abroncs- és raktár-beszúrások NOT EXISTS / ON CONFLICT védettek,
--   a mérések viszont NEM – azok minden futáskor újra beszúródnak.
--   Tiszta újrakezdéshez lásd a fájl végén a takarító blokkot.
--
-- Az értékek hashtext()-ből származnak: determinisztikusak (ugyanaz a
-- séma ugyanazt az eredményt adja), de életszerűen szórnak.
-- =============================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 0) Triggerek felfüggesztése a tömeges betöltés idejére
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.tires    DISABLE TRIGGER trg_notify_tire_threshold;
ALTER TABLE public.vehicles DISABLE TRIGGER trg_distribute_odometer_delta;


-- ─────────────────────────────────────────────────────────────
-- 1) JÁRMŰPARK
-- ─────────────────────────────────────────────────────────────
WITH fleet(vid, plate, vtype, axles, vstatus, km, vyear, brand, model) AS (VALUES
  (1,  'LNF-421', 'truck',   NULL::smallint, 'active',      412500, 2019::smallint, 'Volvo',    'FH16 750'),
  (2,  'MRT-887', 'truck',   NULL,           'active',      268900, 2021,           'Scania',   'R 450'),
  (3,  'KPD-315', 'truck',   NULL,           'active',      531200, 2017,           'Mercedes', 'Actros 1848'),
  (12, 'JHV-604', 'truck',   NULL,           'active',      189300, 2022,           'DAF',      'XF 480'),
  (13, 'NBX-752', 'truck',   NULL,           'maintenance',  97400, 2023,           'MAN',      'TGX 18.510'),
  (4,  'POT-101', 'trailer', 2,              'active',           0, 2018,           'Krone',    'Profi Liner'),
  (5,  'POT-202', 'trailer', 3,              'active',           0, 2020,           'Schmitz',  'S.CS Universal'),
  (6,  'POT-303', 'trailer', 3,              'active',           0, 2016,           'Kögel',    'Cargo'),
  (7,  'POT-404', 'trailer', 2,              'active',           0, 2021,           'Krone',    'Mega Liner'),
  (8,  'POT-505', 'trailer', 1,              'active',           0, 2015,           'Wielton',  'NS 3'),
  (9,  'POT-606', 'trailer', 3,              'active',           0, 2022,           'Schmitz',  'S.KO Cool'),
  (10, 'POT-707', 'trailer', 1,              'active',           0, 2014,           'Kögel',    'Box'),
  (11, 'POT-808', 'trailer', 2,              'active',           0, 2019,           'Krone',    'Dry Liner')
)
UPDATE public.vehicles v
SET plate_number = f.plate, type = f.vtype::vehicle_type, axle_count = f.axles,
    status = f.vstatus, current_km = f.km, year = f.vyear,
    brand = f.brand, model = f.model
FROM fleet f
WHERE v.id = f.vid AND v.company_id = 8;


-- ─────────────────────────────────────────────────────────────
-- 2) SOFŐR–JÁRMŰ HOZZÁRENDELÉS (Many-to-Many kapcsolótábla)
-- ─────────────────────────────────────────────────────────────
INSERT INTO public.driver_vehicles (profile_id, vehicle_id)
SELECT p.id, m.vid
FROM (VALUES
  ('Sziladi', 1), ('Sziladi', 3),
  ('Teszt Elek', 2), ('Teszt Elek', 12)
) AS m(dname, vid)
JOIN public.profiles p ON p.full_name = m.dname AND p.company_id = 8
ON CONFLICT (profile_id, vehicle_id) DO NOTHING;


-- ─────────────────────────────────────────────────────────────
-- 3) ABRONCSOK FELSZERELÉSE a hiányzó pozíciókra
--    kamion: FL, FR, RL1, RL2, RR1, RR2
--    pótkocsi: T{n}_L, T{n}_R  (n = tengelyszám) – a blueprint kódjai
-- ─────────────────────────────────────────────────────────────
WITH slots AS (
  SELECT v.id AS vid, v.type::text AS vtype, pos.code
  FROM public.vehicles v
  CROSS JOIN LATERAL (
    SELECT unnest(
      CASE WHEN v.type = 'truck'
           THEN ARRAY['FL','FR','RL1','RL2','RR1','RR2']
           ELSE (SELECT array_agg(c ORDER BY c)
                 FROM (SELECT 'T' || i || '_L' AS c FROM generate_series(1, COALESCE(v.axle_count, 2)) i
                       UNION ALL
                       SELECT 'T' || i || '_R'      FROM generate_series(1, COALESCE(v.axle_count, 2)) i) s)
      END) AS code
  ) pos
  WHERE v.company_id = 8
),
calc AS (SELECT s.*, abs(hashtext(s.vid::text || s.code)) AS h FROM slots s)
INSERT INTO public.tires (
  vehicle_id, company_id, position, status, operational_status,
  brand, model, size, serial_number, dot_number, barcode,
  current_mm, current_bar, last_inspection_date, accumulated_mileage
)
SELECT
  c.vid, 8, c.code, 'mounted', 'good',
  (ARRAY['Michelin','Continental','Bridgestone','Goodyear','Hankook'])[(c.h % 5) + 1],
  (ARRAY['X Line Energy D','Conti EcoPlus HD3','Ecopia H002','KMAX D','e-cube MAX'])[(c.h % 5) + 1],
  CASE WHEN c.vtype = 'truck' AND c.code IN ('FL','FR') THEN '385/65 R22.5' ELSE '315/70 R22.5' END,
  'SN' || lpad(((c.h % 900000) + 100000)::text, 6, '0'),
  'DOT' || lpad(((c.h / 7) % 52 + 1)::text, 2, '0') || '2' || ((c.h % 5) + 1)::text,
  '59' || lpad(((c.h / 3) % 10000000)::text, 8, '0'),
  round((4.0 + (c.h % 130) / 10.0)::numeric, 1),
  -- ~15% kritikus nyomás, ~30% korrigálandó, a többi rendben
  CASE WHEN c.h % 7 = 0       THEN 6.0
       WHEN c.h % 7 IN (1, 2) THEN round((7.0 + (c.h % 12) / 10.0)::numeric, 1)
       ELSE                        round((8.6 + (c.h % 8) / 10.0)::numeric, 1) END,
  now()::timestamp - ((c.h % 20) || ' days')::interval,
  20000 + (c.h % 90000)
FROM calc c
WHERE NOT EXISTS (
  SELECT 1 FROM public.tires t WHERE t.vehicle_id = c.vid AND t.position = c.code
);


-- ─────────────────────────────────────────────────────────────
-- 4) MÉRÉSI IDŐSOR – 13 hét
--    A lineáris kopás miatt a get_fleet_analytics regr_slope-ja
--    értelmes csere-előrejelzést tud adni.
-- ─────────────────────────────────────────────────────────────
WITH assign(vid, dname, weeks) AS (VALUES
  (1,  'Sziladi',    ARRAY[0,1,2,3,4,6,7,8,10,11,12]),   -- 2 kihagyott hét
  (3,  'Sziladi',    ARRAY[0,1,2,3,4,6,7,8,10,11,12]),
  (2,  'Teszt Elek', ARRAY[5,6,7,8,9,10,11,12]),          -- 5 hete abbahagyta
  (12, 'Teszt Elek', ARRAY[5,6,7,8,9,10,11,12]),
  (4,  'Teszt',      ARRAY[1,6]),                          -- alkalmi ellenőrzés
  (5,  'Teszt',      ARRAY[1,6]),
  (9,  'Teszt',      ARRAY[1,6])
),
src AS (
  SELECT t.id AS tire_id, t.vehicle_id, p.id AS user_id, w, v.current_km,
         abs(hashtext(t.vehicle_id::text || t.position)) AS h
  FROM assign a
  JOIN public.vehicles v ON v.id = a.vid
  JOIN public.tires    t ON t.vehicle_id = a.vid AND t.status = 'mounted'
  JOIN public.profiles p ON p.full_name = a.dname AND p.company_id = 8
  CROSS JOIN LATERAL unnest(a.weeks) AS w
)
INSERT INTO public.inspections (
  tire_id, vehicle_id, user_id, measured_tread_depth_mm, measured_pressure_bar,
  odometer_at_inspection, has_damage, measured_at
)
SELECT
  s.tire_id, s.vehicle_id, s.user_id,
  -- 12 hete indult a start_mm-ről, hetente wear mm-t kopik (min. 3.1 mm,
  -- mert a tire_specs 3 mm alatt nem enged menteni)
  GREATEST(3.1, round(
    ((13.0 + (s.h % 60) / 10.0) - (0.20 + ((s.h / 7) % 70) / 100.0) * (12 - s.w))::numeric, 1)),
  CASE WHEN s.h % 7 = 0       THEN 6.0 + (s.w % 2) * 0.4
       WHEN s.h % 7 IN (1, 2) THEN round((7.0 + ((s.h + s.w) % 12) / 10.0)::numeric, 1)
       ELSE                        round((8.6 + ((s.h + s.w) % 8) / 10.0)::numeric, 1) END,
  GREATEST(0, s.current_km - s.w * 3500),
  false,
  now()::timestamp - ((s.w * 7 + 3) || ' days')::interval
FROM src s;

-- Sziladi legfrissebb mérései legyenek MAIAK → ő a türelmi időn belül van,
-- így az emlékeztető-lista SZELEKTÍV (csak a leállt sofőr kerül rá).
WITH newest AS (
  SELECT i.id FROM public.inspections i
  JOIN public.profiles p ON p.id = i.user_id
  JOIN public.vehicles v ON v.id = i.vehicle_id
  WHERE p.full_name = 'Sziladi' AND v.company_id = 8
    AND i.measured_at > now()::timestamp - interval '5 days'
)
UPDATE public.inspections i SET measured_at = now()::timestamp - interval '4 hours'
FROM newest n WHERE i.id = n.id;

-- Hét közbeni mérés (5 napja) – hogy a HETI jelentésnek is legyen tartalma
INSERT INTO public.inspections (
  tire_id, vehicle_id, user_id, measured_tread_depth_mm, measured_pressure_bar,
  odometer_at_inspection, has_damage, measured_at
)
SELECT t.id, t.vehicle_id, p.id,
       LEAST(25, round((t.current_mm + 0.1)::numeric, 1)), t.current_bar,
       GREATEST(0, v.current_km - 1800), false,
       now()::timestamp - interval '5 days'
FROM public.tires t
JOIN public.vehicles v ON v.id = t.vehicle_id
JOIN public.profiles p ON p.full_name = 'Sziladi' AND p.company_id = 8
WHERE t.company_id = 8 AND t.status = 'mounted'
  AND v.plate_number IN ('LNF-421', 'KPD-315');


-- ─────────────────────────────────────────────────────────────
-- 5) AZ ABRONCSOK AKTUÁLIS ÉRTÉKE = A LEGUTOLSÓ MÉRÉS
--    (különben az adatlap és az idősor ellentmondana egymásnak)
-- ─────────────────────────────────────────────────────────────
WITH latest AS (
  SELECT DISTINCT ON (i.tire_id)
         i.tire_id, i.measured_tread_depth_mm AS mm, i.measured_pressure_bar AS bar, i.measured_at
  FROM public.inspections i
  JOIN public.vehicles v ON v.id = i.vehicle_id
  WHERE v.company_id = 8
  ORDER BY i.tire_id, i.measured_at DESC
)
UPDATE public.tires t
SET current_mm = l.mm, current_bar = l.bar, last_inspection_date = l.measured_at,
    operational_status = public.tire_wear_status(v.type::text, l.mm, l.bar)
FROM latest l
JOIN public.tires t2 ON t2.id = l.tire_id
JOIN public.vehicles v ON v.id = t2.vehicle_id
WHERE t.id = l.tire_id;

-- A mérés nélküli (pótkocsi) abroncsok státusza is legyen konzisztens
UPDATE public.tires t
SET operational_status = public.tire_wear_status(v.type::text, t.current_mm, t.current_bar)
FROM public.vehicles v
WHERE v.id = t.vehicle_id AND t.company_id = 8
  AND t.operational_status IS DISTINCT FROM
      public.tire_wear_status(v.type::text, t.current_mm, t.current_bar);


-- ─────────────────────────────────────────────────────────────
-- 6) SÉRÜLÉS-JELENTÉSEK (a trg_log_tire_damage_event naplózza)
-- ─────────────────────────────────────────────────────────────
UPDATE public.tires SET has_damage = true
WHERE id IN (
  SELECT t.id FROM public.tires t JOIN public.vehicles v ON v.id = t.vehicle_id
  WHERE t.company_id = 8 AND t.status = 'mounted'
    AND v.plate_number IN ('KPD-315', 'POT-303')
  ORDER BY t.current_mm ASC LIMIT 2
);

-- A sérülések a vizsgált héten belülre kerüljenek (jelentés-tartalom)
UPDATE public.tire_history
SET event_date = now()::timestamp - interval '4 days'
WHERE action = 'damage_reported' AND event_date > now()::timestamp - interval '1 day';


-- ─────────────────────────────────────────────────────────────
-- 7) RAKTÁRKÉSZLET (vehicle_id IS NULL → szabad abroncs)
-- ─────────────────────────────────────────────────────────────
INSERT INTO public.tires (
  company_id, vehicle_id, position, status, operational_status,
  brand, model, size, serial_number, dot_number, barcode, current_mm, current_bar
)
SELECT 8, NULL, NULL, 'stored',
  CASE WHEN d.mm >= 12 THEN 'good' WHEN d.mm > 4 THEN 'warning' ELSE 'critical' END,
  d.brand, d.model, d.size,
  'SN' || lpad((700000 + d.n * 137)::text, 6, '0'),
  'DOT' || lpad(((d.n * 5) % 52 + 1)::text, 2, '0') || '25',
  '59' || lpad((41000000 + d.n * 9173)::text, 8, '0'),
  d.mm, NULL
FROM (VALUES
  (1, 'Michelin',    'X Line Energy D',   '315/70 R22.5', 17.5),
  (2, 'Michelin',    'X Line Energy T',   '385/65 R22.5', 16.0),
  (3, 'Continental', 'Conti EcoPlus HD3', '315/70 R22.5', 15.5),
  (4, 'Continental', 'Conti Hybrid HS3',  '385/65 R22.5', 18.0),
  (5, 'Bridgestone', 'Ecopia H002',       '315/70 R22.5', 11.0),
  (6, 'Goodyear',    'KMAX D',            '315/70 R22.5',  9.5),
  (7, 'Goodyear',    'KMAX S',            '385/65 R22.5', 16.5),
  (8, 'Hankook',     'e-cube MAX',        '315/70 R22.5',  7.0),
  (9, 'Hankook',     'SmartFlex DH31',    '315/70 R22.5', 14.0),
  (10,'Bridgestone', 'Duravis R-Drive',   '385/65 R22.5',  5.5)
) AS d(n, brand, model, size, mm)
WHERE NOT EXISTS (
  SELECT 1 FROM public.tires t
  WHERE t.company_id = 8 AND t.vehicle_id IS NULL
    AND t.serial_number = 'SN' || lpad((700000 + d.n * 137)::text, 6, '0')
);


-- ─────────────────────────────────────────────────────────────
-- 8) KIKÜLDÖTT EMLÉKEZTETŐK a leállt sofőrnek
--    (a jelentés "kiküldött emlékeztető" sorát ez tölti meg)
-- ─────────────────────────────────────────────────────────────
INSERT INTO public.notification_log (company_id, profile_id, kind, channel, sent_at, meta)
SELECT 8, p.id, 'missing_upload', 'push',
       now() - (d.days || ' days')::interval,
       jsonb_build_object('plate', 'MRT-887', 'days_since_last', d.days + 5, 'grace_days', 1)
FROM (VALUES (2), (9), (16), (23)) AS d(days)
JOIN public.profiles p ON p.full_name = 'Teszt Elek' AND p.company_id = 8;


-- ─────────────────────────────────────────────────────────────
-- 9) ELŐFIZETÉS (webes kapu) + HETI JELENTÉS-ÜTEMEZÉS
--    Címzett SZÁNDÉKOSAN üres: a jelentés elkészül és látszik az
--    appban, de magától nem küld e-mailt. Az appban bármikor
--    megadható címzett.
-- ─────────────────────────────────────────────────────────────
INSERT INTO public.subscriptions (company_id, plan_id, status, current_period_start, current_period_end)
SELECT 8, 'free', 'active', now() - interval '10 days', now() + interval '20 days'
WHERE NOT EXISTS (SELECT 1 FROM public.subscriptions WHERE company_id = 8);

INSERT INTO public.report_schedules (company_id, cadence, enabled, email_recipients)
VALUES (8, 'weekly', true, '{}')
ON CONFLICT (company_id) DO UPDATE SET cadence = 'weekly', enabled = true;


-- ─────────────────────────────────────────────────────────────
-- 10) Triggerek visszakapcsolása
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.tires    ENABLE TRIGGER trg_notify_tire_threshold;
ALTER TABLE public.vehicles ENABLE TRIGGER trg_distribute_odometer_delta;

COMMIT;


-- =============================================================
-- UTÓLAG: kezdő jelentések generálása (a Jelentések képernyőhöz)
-- A generate_report() a HÍVÓ cégére dolgozik, ezért bejelentkezett
-- munkamenetből kell futtatni – vagy az appból, a "Jelentés készítése
-- most" gombbal.
-- =============================================================
-- SELECT public.generate_report('weekly');
-- SELECT public.generate_report('monthly');


-- =============================================================
-- TAKARÍTÁS – tiszta újrakezdéshez (VIGYÁZAT: adatot töröl!)
-- =============================================================
-- BEGIN;
--   DELETE FROM public.reports          WHERE company_id = 8;
--   DELETE FROM public.notification_log WHERE company_id = 8;
--   DELETE FROM public.inspections i USING public.vehicles v
--     WHERE v.id = i.vehicle_id AND v.company_id = 8;
--   DELETE FROM public.tire_history th USING public.vehicles v
--     WHERE v.id = th.vehicle_id AND v.company_id = 8;
--   DELETE FROM public.tires WHERE company_id = 8;
-- COMMIT;
