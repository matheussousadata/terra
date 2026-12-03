grant select (device_id,soil_pct,air_temp_c,air_humidity_pct,pump_on,recorded_at)
on public.terra_readings to anon;
create policy terra_read_published on public.terra_readings
for select to anon using (recorded_at >= now() - interval '7 days');
create schema if not exists terra_private;
create table terra_private.analysis_quota (
  singleton boolean primary key default true check (singleton),
  token_hash text not null,
  day date not null default (timezone('UTC', now())::date),
  used integer not null default 0
);
create function public.terra_claim_analysis(token text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update terra_private.analysis_quota q
  set day = timezone('UTC', now())::date,
      used = case when q.day = timezone('UTC', now())::date then q.used + 1 else 1 end
  where singleton
    and q.token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
    and (q.day <> timezone('UTC', now())::date or q.used < 20);
  return found;
end;
$$;
revoke all on function public.terra_claim_analysis(text) from public, anon, authenticated;
grant execute on function public.terra_claim_analysis(text) to anon;
