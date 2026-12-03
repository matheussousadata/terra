alter table public.terra_readings add column ai_summary text check (length(ai_summary) <= 1400);
grant select (ai_summary) on public.terra_readings to anon;
grant insert (ai_summary) on public.terra_readings to authenticated;
