-- ============================================================
-- Accurate mileage + an odometer that can be corrected.
--
-- MILEAGE (replaces the logic in 0005)
--   Only the distance between two full tanks can be matched to an exact
--   number of litres, so:
--     avg_mileage = km between full tanks / every litre added after the
--                   first full tank, up to and including the last one
--   Partial fills of any size are counted. Partials logged after the last
--   full tank wait for the next full tank, because that fuel is still
--   (partly) in the tank. Needs two full tanks; until then it is null and
--   the app shows a labelled estimate.
--   Fills at the same odometer reading are treated as one visit.
--   fuel_logs.missed_fill = "I forgot to log a fill before this one": that
--   tank is left out instead of inflating the average.
--
-- ODOMETER (replaces "highest number ever seen")
--   The newest real reading wins: a manual update, a fuel fill or a trip's
--   end reading. Trips without an end reading (GPS rides, older app
--   versions) add their distance on top, and the result is flagged as an
--   estimate until the next real reading. Editing or deleting any of these
--   recalculates it, so typos no longer stick.
-- ============================================================

alter table public.fuel_logs add column if not exists missed_fill boolean not null default false;
alter table public.trips add column if not exists start_odometer_km numeric;
alter table public.trips add column if not exists end_odometer_km numeric;
alter table public.bikes add column if not exists odometer_estimated boolean not null default false;

create table if not exists public.odometer_readings (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid not null references public.bikes(id) on delete cascade,
  reading_km numeric not null check (reading_km >= 0),
  source text not null default 'manual' check (source in ('initial', 'manual')),
  read_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists odometer_readings_bike_idx on public.odometer_readings (bike_id, read_at desc);
create index if not exists fuel_logs_bike_odometer_idx on public.fuel_logs (bike_id, odometer_km);
create index if not exists trips_bike_logged_idx on public.trips (bike_id, logged_at desc);

alter table public.odometer_readings enable row level security;
drop policy if exists "Odometer readings are managed by bike owner" on public.odometer_readings;
create policy "Odometer readings are managed by bike owner" on public.odometer_readings
  for all to authenticated
  using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = (select auth.uid())));

-- ---- Odometer ------------------------------------------------
create or replace function public.recompute_bike_odometer(target_bike_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  start_km numeric;
  start_at timestamptz;
  base_km numeric;
  base_at timestamptz;
  extra_km numeric := 0;
begin
  select reading_km, read_at into start_km, start_at
    from public.odometer_readings
    where bike_id = target_bike_id and source = 'initial'
    order by read_at desc limit 1;

  select km, at into base_km, base_at
    from (
      select reading_km as km, read_at as at
        from public.odometer_readings where bike_id = target_bike_id and source <> 'initial'
      union all
      select odometer_km, logged_at from public.fuel_logs where bike_id = target_bike_id
      union all
      select end_odometer_km, logged_at from public.trips
        where bike_id = target_bike_id and end_odometer_km is not null
    ) readings
    order by at desc nulls last, km desc
    limit 1;

  if base_km is null then
    base_km := start_km;
    base_at := start_at;
  elsif start_at > base_at and start_km > base_km then
    -- Only back-dated logs so far: the number typed when adding the bike is newer.
    base_km := start_km;
    base_at := start_at;
  end if;

  if base_km is null then
    return; -- nothing to go on, keep the stored value
  end if;

  select coalesce(sum(distance_km), 0) into extra_km
    from public.trips
    where bike_id = target_bike_id and end_odometer_km is null and logged_at > base_at;

  update public.bikes
    set odometer_km = base_km + extra_km,
        odometer_estimated = extra_km > 0
    where id = target_bike_id
      and (odometer_km, odometer_estimated) is distinct from (base_km + extra_km, extra_km > 0);
end;
$function$;

-- ---- Mileage -------------------------------------------------
create or replace function public.recompute_bike_fuel_stats(target_bike_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  r record;
  anchor_km numeric;            -- odometer at the last full tank
  tank_litres numeric := 0;     -- litres added since then
  tank_broken boolean := false; -- a fill in this tank was never logged
  total_km numeric := 0;
  total_litres numeric := 0;
  seg_mileage numeric;
begin
  for r in
    select odometer_km,
           sum(coalesce(litres, 0)) as litres,
           bool_or(coalesce(full_tank, false)) as is_full,
           bool_or(missed_fill) as missed,
           (array_agg(id order by created_at desc, id) filter (where full_tank))[1] as full_id
    from public.fuel_logs
    where bike_id = target_bike_id
    group by odometer_km
    order by odometer_km
  loop
    tank_litres := tank_litres + r.litres;
    tank_broken := tank_broken or r.missed;
    seg_mileage := null;

    if r.is_full then
      if anchor_km is not null and not tank_broken and tank_litres > 0 then
        seg_mileage := round((r.odometer_km - anchor_km) / tank_litres, 2);
        total_km := total_km + (r.odometer_km - anchor_km);
        total_litres := total_litres + tank_litres;
      end if;
      anchor_km := r.odometer_km;
      tank_litres := 0;
      tank_broken := false;
    end if;

    update public.fuel_logs
      set mileage = case when id = r.full_id then seg_mileage end
      where bike_id = target_bike_id and odometer_km = r.odometer_km
        and mileage is distinct from (case when id = r.full_id then seg_mileage end);
  end loop;

  update public.bikes
    set avg_mileage = round(total_km / nullif(total_litres, 0), 2)
    where id = target_bike_id
      and avg_mileage is distinct from round(total_km / nullif(total_litres, 0), 2);
end;
$function$;

-- ---- Triggers ------------------------------------------------
create or replace function public.trg_recompute_fuel_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- The recompute updates fuel_logs itself; ignore those nested firings.
  if pg_trigger_depth() > 1 then return null; end if;

  if tg_op <> 'INSERT' then
    perform public.recompute_bike_fuel_stats(old.bike_id);
    perform public.recompute_bike_odometer(old.bike_id);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.bike_id is distinct from old.bike_id) then
    perform public.recompute_bike_fuel_stats(new.bike_id);
    perform public.recompute_bike_odometer(new.bike_id);
  end if;
  return null;
end;
$function$;

create or replace function public.trg_recompute_odometer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op <> 'INSERT' then
    perform public.recompute_bike_odometer(old.bike_id);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.bike_id is distinct from old.bike_id) then
    perform public.recompute_bike_odometer(new.bike_id);
  end if;
  return null;
end;
$function$;

create or replace function public.trg_save_initial_odometer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.odometer_readings (bike_id, reading_km, source, read_at)
    values (new.id, greatest(coalesce(new.odometer_km, 0), 0), 'initial', coalesce(new.created_at, now()));
  return null;
end;
$function$;

drop trigger if exists trg_fuel_stats_after_change on public.fuel_logs;
create trigger trg_fuel_stats_after_change
  after insert or update or delete on public.fuel_logs
  for each row execute function public.trg_recompute_fuel_stats();

drop trigger if exists trg_bump_odometer_for_trip on public.trips;
drop trigger if exists trg_trip_odometer on public.trips;
create trigger trg_trip_odometer
  after insert or update or delete on public.trips
  for each row execute function public.trg_recompute_odometer();

drop trigger if exists trg_reading_odometer on public.odometer_readings;
create trigger trg_reading_odometer
  after insert or update or delete on public.odometer_readings
  for each row execute function public.trg_recompute_odometer();

drop trigger if exists trg_initial_odometer on public.bikes;
create trigger trg_initial_odometer
  after insert on public.bikes
  for each row execute function public.trg_save_initial_odometer();

-- Leftovers from earlier versions; no trigger uses them any more.
drop trigger if exists trg_calc_fuel_mileage on public.fuel_logs;
drop function if exists public.calc_fuel_mileage();
drop function if exists public.bump_bike_odometer_for_trip();

-- These run from triggers only; nobody should be able to call them directly.
revoke execute on function public.recompute_bike_odometer(uuid) from public, anon, authenticated;
revoke execute on function public.recompute_bike_fuel_stats(uuid) from public, anon, authenticated;
revoke execute on function public.trg_recompute_fuel_stats() from public, anon, authenticated;
revoke execute on function public.trg_recompute_odometer() from public, anon, authenticated;
revoke execute on function public.trg_save_initial_odometer() from public, anon, authenticated;

-- ---- Bring existing bikes over -------------------------------
-- A bike with no logs keeps the number it has as its starting reading.
-- Bikes with logs already have dated readings.
insert into public.odometer_readings (bike_id, reading_km, source, read_at)
  select b.id, greatest(coalesce(b.odometer_km, 0), 0), 'initial', coalesce(b.created_at, now())
  from public.bikes b
  where not exists (select 1 from public.fuel_logs f where f.bike_id = b.id)
    and not exists (select 1 from public.trips t where t.bike_id = b.id)
    and not exists (select 1 from public.odometer_readings o where o.bike_id = b.id);

do $$
declare b record;
begin
  for b in select distinct bike_id from public.fuel_logs loop
    perform public.recompute_bike_fuel_stats(b.bike_id);
    perform public.recompute_bike_odometer(b.bike_id);
  end loop;
end $$;
