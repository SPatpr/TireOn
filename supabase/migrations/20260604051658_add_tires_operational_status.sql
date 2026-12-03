
-- Operatív státusz (good/warning/critical) tárolásához külön oszlop,
-- mivel a meglévő status ENUM (mounted/stored/disposed/damaged) fizikai állapot.
ALTER TABLE public.tires
ADD COLUMN operational_status VARCHAR(20)
  CHECK (operational_status IN ('good', 'warning', 'critical'));
