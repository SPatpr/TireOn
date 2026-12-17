-- =============================================================
-- get_fleet_analytics: helyes darabszámok a sürgősségi szűrőkhöz
--
-- Hiba: az upcoming_replacements a 10 legsürgősebb cserére volt vágva, és az
-- app ebből a 10 sorból számolta a szűrők darabszámát. Ha legalább 10 csere
-- „Azonnal” szintű volt, a „Sürgős” és a „Hamarosan” tévesen 0-t mutatott,
-- és ezek a cserék nem is látszottak.
--
-- Javítás:
--   • upcoming_replacements: szintenként (now / urgent / soon / planned)
--     legfeljebb 50 sor, a sorrend változatlan
--   • új kulcs: replacement_counts – a TELJES darabszám szintenként
-- A régi app-verziók a plusz kulcsot figyelmen kívül hagyják.
--
-- Az ÉLŐ definíción cserélünk (mint a 20261117120000 migráció); ha valamelyik
-- minta nincs meg, hibával leáll, és semmi nem változik.
-- =============================================================

DO $do$
DECLARE
  v_def  text := pg_get_functiondef('public.get_fleet_analytics()'::regprocedure);
  v_pair text[];
  v_pairs text[] := ARRAY[
    ARRAY[
      E'  v_upcoming   jsonb;\n',
      E'  v_upcoming   jsonb;\n  v_repl_counts jsonb;\n'
    ],
    ARRAY[
      E'  SELECT jsonb_agg(row_to_json(x)) INTO v_upcoming FROM (\n',
      E'  SELECT jsonb_agg(row_to_json(x)),\n'
      || E'         (SELECT jsonb_build_object(\n'
      || E'            ''now'',     count(*) FILTER (WHERE r.urgency_level = ''now''),\n'
      || E'            ''urgent'',  count(*) FILTER (WHERE r.urgency_level = ''urgent''),\n'
      || E'            ''soon'',    count(*) FILTER (WHERE r.urgency_level = ''soon''),\n'
      || E'            ''planned'', count(*) FILTER (WHERE r.urgency_level = ''planned''))\n'
      || E'          FROM ranked r)\n'
      || E'    INTO v_upcoming, v_repl_counts FROM (\n'
    ],
    ARRAY[
      E'    FROM ranked\n    ORDER BY CASE urgency_level',
      E'    FROM (\n'
      || E'      SELECT r.*, row_number() OVER (\n'
      || E'        PARTITION BY r.urgency_level\n'
      || E'        ORDER BY r.km_left_raw ASC NULLS LAST, r.days_raw ASC NULLS LAST, r.id) AS level_rn\n'
      || E'      FROM ranked r\n'
      || E'    ) lr\n'
      || E'    WHERE lr.level_rn <= 50\n'
      || E'    ORDER BY CASE urgency_level'
    ],
    ARRAY[
      E'km_left_raw ASC NULLS LAST, days_raw ASC NULLS LAST\n    LIMIT 10\n  ) x;',
      E'km_left_raw ASC NULLS LAST, days_raw ASC NULLS LAST, id\n  ) x;'
    ],
    ARRAY[
      E'    ''upcoming_replacements'', COALESCE(v_upcoming, ''[]''::jsonb),\n',
      E'    ''upcoming_replacements'', COALESCE(v_upcoming, ''[]''::jsonb),\n'
      || E'    ''replacement_counts'', v_repl_counts,\n'
    ]
  ];
BEGIN
  IF position('replacement_counts' IN v_def) > 0 THEN
    RETURN; -- már alkalmazva
  END IF;

  FOREACH v_pair SLICE 1 IN ARRAY v_pairs LOOP
    IF position(v_pair[1] IN v_def) = 0 THEN
      RAISE EXCEPTION 'get_fleet_analytics: a várt minta nem található: %', v_pair[1];
    END IF;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  END LOOP;

  EXECUTE v_def;
END;
$do$;
