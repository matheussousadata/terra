create table public.terra_readings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  device_id text not null check (device_id ~ '^[a-zA-Z0-9_-]{1,40}$'),
  soil_pct numeric(5,2) not null check (soil_pct between 0 and 100),
  air_temp_c numeric(5,2) check (air_temp_c between -40 and 85),
  air_humidity_pct numeric(5,2) check (air_humidity_pct between 0 and 100),
  pump_on boolean,
  recorded_at timestamptz not null default now()
);
create index terra_readings_recent on public.terra_readings (owner_id, recorded_at desc);
alter table public.terra_readings enable row level security;
revoke all on public.terra_readings from public, anon, authenticated;
grant select on public.terra_readings to authenticated;
grant insert (id, device_id, soil_pct, air_temp_c, air_humidity_pct, pump_on)
  on public.terra_readings to authenticated;
create policy terra_read_own on public.terra_readings
  for select to authenticated using (owner_id = (select auth.uid()));
create policy terra_insert_own on public.terra_readings
  for insert to authenticated with check (owner_id = (select auth.uid()));
