-- Évjárat oszlop a járművekhez (webes tömeges import: "Évjárat" mező).
-- Additív, nullable – meglévő sorokat nem érint.
ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS year smallint
  CHECK (year IS NULL OR (year >= 1950 AND year <= 2100));
