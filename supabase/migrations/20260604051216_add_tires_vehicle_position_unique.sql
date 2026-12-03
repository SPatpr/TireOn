
-- Az upsert működéséhez unique constraint kell a (vehicle_id, position) párra.
-- NULL értékek esetén a PostgreSQL nem ütközteti a sorokat, így
-- a raktáron lévő (position=NULL) gumiknál nincs probléma.
ALTER TABLE public.tires
ADD CONSTRAINT tires_vehicle_id_position_key UNIQUE (vehicle_id, position);
