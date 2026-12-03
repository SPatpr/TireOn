
-- driver_vehicles
CREATE INDEX IF NOT EXISTS idx_driver_vehicles_vehicle_id  ON public.driver_vehicles(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_driver_vehicles_profile_id  ON public.driver_vehicles(profile_id);

-- inspections
CREATE INDEX IF NOT EXISTS idx_inspections_tire_id         ON public.inspections(tire_id);
CREATE INDEX IF NOT EXISTS idx_inspections_vehicle_id      ON public.inspections(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_inspections_user_id         ON public.inspections(user_id);

-- pending_invitations
CREATE INDEX IF NOT EXISTS idx_pending_inv_company_id      ON public.pending_invitations(company_id);
CREATE INDEX IF NOT EXISTS idx_pending_inv_invited_by      ON public.pending_invitations(invited_by);

-- profiles
CREATE INDEX IF NOT EXISTS idx_profiles_company_id         ON public.profiles(company_id);

-- subscriptions
CREATE INDEX IF NOT EXISTS idx_subscriptions_company_id    ON public.subscriptions(company_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_id       ON public.subscriptions(plan_id);

-- tire_history
CREATE INDEX IF NOT EXISTS idx_tire_history_tire_id        ON public.tire_history(tire_id);
CREATE INDEX IF NOT EXISTS idx_tire_history_vehicle_id     ON public.tire_history(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_tire_history_performed_by   ON public.tire_history(performed_by);

-- tires
CREATE INDEX IF NOT EXISTS idx_tires_vehicle_id            ON public.tires(vehicle_id);

-- vehicles
CREATE INDEX IF NOT EXISTS idx_vehicles_company_id         ON public.vehicles(company_id);
