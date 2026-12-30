-- ============================================================
-- Know My Bike: all four waiting database updates in one go.
--
-- Deletes no records and no files. It counts every rider record first and
-- again at the end. If any are missing, it stops and undoes everything.
-- It runs as one step: either all of it applies, or none of it does.
-- Safe to run twice.
--
-- Values it recalculates or renames are saved first in the schema
-- before_update_2026_12_30, which the app and its users can't open.
-- ============================================================
begin;

create schema if not exists before_update_2026_12_30;
revoke all on schema before_update_2026_12_30 from public;
create table if not exists before_update_2026_12_30.bikes as select id, odometer_km, avg_mileage from public.bikes;
create table if not exists before_update_2026_12_30.fuel_logs as select id, mileage from public.fuel_logs;
create table if not exists before_update_2026_12_30.ride_members as select id, username from public.ride_members where username = 'You';
drop table if exists before_update_2026_12_30.record_counts; -- this file's own count, from an earlier run
create table before_update_2026_12_30.record_counts (what text primary key, n bigint not null);

do $$
declare t text;
begin
  foreach t in array array['auth.users', 'storage.objects', 'public.profiles', 'public.bikes', 'public.fuel_logs',
    'public.expenses', 'public.trips', 'public.documents', 'public.reminders', 'public.rides', 'public.ride_members',
    'public.ride_stops', 'public.bike_riders', 'public.ride_expenses', 'public.expense_templates', 'public.ai_messages'] loop
    if to_regclass(t) is not null then
      execute format('insert into before_update_2026_12_30.record_counts select %L, count(*) from %s', t, t);
    end if;
  end loop;
end $$;

-- ############################################################
-- Part 1 of 4: Mileage and odometer
-- ############################################################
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

-- ############################################################
-- Part 2 of 4: Live ride positions
-- ############################################################
-- ============================================================
-- Live rider positions on group rides.
--
-- One row per rider per ride, holding only the LATEST position (no trail
-- is kept). Only riders who joined the ride can read it, a rider can only
-- write their own, and everything is deleted when the ride ends or the
-- rider leaves. Safe to re-run.
-- ============================================================

create table if not exists public.ride_positions (
  ride_id uuid not null,
  user_id uuid not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  speed_kmh real,
  heading real,
  accuracy_m real,
  updated_at timestamptz not null default now(),
  primary key (ride_id, user_id),
  -- Removing a member (or the ride) removes their position with it.
  foreign key (ride_id, user_id) references public.ride_members (ride_id, user_id) on delete cascade
);

alter table public.ride_positions enable row level security;
revoke all on public.ride_positions from anon;
grant select, insert, update, delete on public.ride_positions to authenticated;

-- A position nobody has refreshed for 2 hours stops being visible to the
-- others, so a phone that died mid-ride doesn't leave a location behind.
drop policy if exists "Joined riders can see live positions" on public.ride_positions;
create policy "Joined riders can see live positions" on public.ride_positions
  for select to authenticated using (
    user_id = (select auth.uid())
    or (
      ride_id in (select public.my_joined_ride_ids())
      and updated_at > now() - interval '2 hours'
    )
  );

drop policy if exists "Riders can start sharing their own position" on public.ride_positions;
create policy "Riders can start sharing their own position" on public.ride_positions
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and ride_id in (select public.my_joined_ride_ids())
    and ride_id in (select id from public.rides where status = 'active')
  );

drop policy if exists "Riders can update their own position" on public.ride_positions;
create policy "Riders can update their own position" on public.ride_positions
  for update to authenticated using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and ride_id in (select public.my_joined_ride_ids())
    and ride_id in (select id from public.rides where status = 'active')
  );

drop policy if exists "Riders can stop sharing their own position" on public.ride_positions;
create policy "Riders can stop sharing their own position" on public.ride_positions
  for delete to authenticated using (user_id = (select auth.uid()));

-- Saves my position and returns everyone's in one round trip. That keeps
-- the "someone fell behind" check working with the screen off, when Android
-- may have paused the realtime connection. Runs as the caller, so the
-- policies above still decide what is allowed.
create or replace function public.share_ride_position(
  p_ride_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_speed_kmh real default null,
  p_heading real default null,
  p_accuracy_m real default null
)
returns setof public.ride_positions
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.ride_positions as rp (ride_id, user_id, lat, lng, speed_kmh, heading, accuracy_m, updated_at)
  values (p_ride_id, auth.uid(), p_lat, p_lng, p_speed_kmh, p_heading, p_accuracy_m, now())
  on conflict (ride_id, user_id) do update
    set lat = excluded.lat,
        lng = excluded.lng,
        speed_kmh = excluded.speed_kmh,
        heading = excluded.heading,
        accuracy_m = excluded.accuracy_m,
        updated_at = excluded.updated_at;

  return query select * from public.ride_positions where ride_id = p_ride_id;
end;
$$;

revoke execute on function public.share_ride_position(uuid, double precision, double precision, real, real, real) from public, anon;
grant execute on function public.share_ride_position(uuid, double precision, double precision, real, real, real) to authenticated;

-- Ending a ride wipes its positions.
create or replace function public.clear_ride_positions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ride_positions where ride_id = new.id;
  return new;
end;
$$;

revoke execute on function public.clear_ride_positions() from public, anon, authenticated;

drop trigger if exists clear_positions_when_ride_ends on public.rides;
create trigger clear_positions_when_ride_ends
  after update of status on public.rides
  for each row when (new.status = 'ended')
  execute function public.clear_ride_positions();

-- An invited user may update their own membership row, but nothing limited
-- WHICH columns: they could point the row at someone else's ride and read
-- its stops and, now, its riders' locations. The app only ever changes
-- `status`, so that is all that stays editable.
revoke update on public.ride_members from anon, authenticated;
grant update (status) on public.ride_members to authenticated;

-- The host used to be saved with the literal name "You", which every other
-- rider then saw. Use their real username.
update public.ride_members m
  set username = p.username
  from public.profiles p
  where p.id = m.user_id and m.username = 'You' and p.username is not null;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ride_positions'
  ) then
    alter publication supabase_realtime add table public.ride_positions;
  end if;
end $$;

-- ############################################################
-- Part 3 of 4: Bike sharing and cost splitting
-- ############################################################
-- ============================================================
-- Shared bikes, ride cost splitting, expense templates, saved AI chats.
--
-- bike_riders, ride_expenses, expense_templates, ai_messages and the
-- logged_by columns were first created by hand in the live project, so
-- section 1 records them here too. Everything is safe to run twice.
-- ============================================================

-- 1. Tables that so far existed only in the live database -------------------
create table if not exists public.bike_riders (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid not null references public.bikes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text,
  role text not null default 'rider' check (role in ('owner','rider')),
  created_at timestamptz default now(),
  unique (bike_id, user_id)
);
create table if not exists public.ride_expenses (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides(id) on delete cascade,
  description text not null,
  amount numeric not null,
  paid_by uuid not null references auth.users(id),
  paid_by_name text,
  split_count integer not null default 1,
  created_at timestamptz default now()
);
create table if not exists public.expense_templates (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid not null references public.bikes(id) on delete cascade,
  label text not null,
  category text not null,
  amount numeric not null,
  note text,
  frequency text not null default 'monthly' check (frequency in ('weekly','monthly','yearly')),
  last_used_at timestamptz,
  created_at timestamptz default now()
);
create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid not null,
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz default now()
);
alter table public.bike_riders enable row level security;
alter table public.ride_expenses enable row level security;
alter table public.expense_templates enable row level security;
alter table public.ai_messages enable row level security;

alter table public.fuel_logs add column if not exists logged_by uuid references auth.users(id);
alter table public.expenses  add column if not exists logged_by uuid references auth.users(id);
alter table public.trips     add column if not exists logged_by uuid references auth.users(id);

create or replace function public.set_logged_by()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.logged_by is null then new.logged_by := auth.uid(); end if;
  return new;
end;
$$;
drop trigger if exists trg_fuel_logged_by on public.fuel_logs;
create trigger trg_fuel_logged_by before insert on public.fuel_logs for each row execute function public.set_logged_by();
drop trigger if exists trg_expenses_logged_by on public.expenses;
create trigger trg_expenses_logged_by before insert on public.expenses for each row execute function public.set_logged_by();
drop trigger if exists trg_trips_logged_by on public.trips;
create trigger trg_trips_logged_by before insert on public.trips for each row execute function public.set_logged_by();

-- 2. Shared bikes -------------------------------------------------------------
-- An invite does nothing until the invited person accepts it.
alter table public.bike_riders add column if not exists status text not null default 'joined';
alter table public.bike_riders drop constraint if exists bike_riders_status_check;
alter table public.bike_riders add constraint bike_riders_status_check check (status in ('invited','joined'));
create index if not exists bike_riders_user_id_idx on public.bike_riders (user_id);

create or replace function public.add_owner_as_rider()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.bike_riders (bike_id, user_id, role, status)
  values (new.id, new.owner_id, 'owner', 'joined')
  on conflict (bike_id, user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists trg_add_owner_as_rider on public.bikes;
create trigger trg_add_owner_as_rider after insert on public.bikes for each row execute function public.add_owner_as_rider();
insert into public.bike_riders (bike_id, user_id, role, status)
  select id, owner_id, 'owner', 'joined' from public.bikes
  on conflict (bike_id, user_id) do nothing;

-- Bikes the signed-in person can use: their own, and shared ones they accepted.
create or replace function public.my_bike_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select bike_id from public.bike_riders where user_id = auth.uid() and status = 'joined';
$$;

drop policy if exists "Bike owner manages riders" on public.bike_riders;
drop policy if exists "Bike riders visible to owner and riders" on public.bike_riders;
create policy "Bike riders visible to owner and riders" on public.bike_riders
  for select using (user_id = auth.uid() or bike_id in (select id from public.bikes where owner_id = auth.uid()));
-- There is deliberately no update policy: accepting goes through
-- accept_bike_invite(), so nobody can point their own row at another bike.
drop policy if exists "Bike owner invites riders" on public.bike_riders;
create policy "Bike owner invites riders" on public.bike_riders
  for insert with check (
    role = 'rider' and status = 'invited'
    and bike_id in (select id from public.bikes where owner_id = auth.uid())
  );
drop policy if exists "Owner removes riders and riders can leave" on public.bike_riders;
create policy "Owner removes riders and riders can leave" on public.bike_riders
  for delete using (
    role = 'rider'
    and (user_id = auth.uid() or bike_id in (select id from public.bikes where owner_id = auth.uid()))
  );

create or replace function public.my_bike_invites()
returns table (bike_id uuid, bike_name text, owner_name text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, p.username
  from public.bike_riders r
  join public.bikes b on b.id = r.bike_id
  left join public.profiles p on p.id = b.owner_id
  where r.user_id = auth.uid() and r.status = 'invited'
  order by r.created_at;
$$;

create or replace function public.accept_bike_invite(target_bike_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.bike_riders set status = 'joined'
    where bike_id = target_bike_id and user_id = auth.uid() and status = 'invited';
  if not found then raise exception 'This invite is no longer available.'; end if;
end;
$$;

-- Names for the rider list and "logged by", without opening up profiles.
-- role is 'former' for someone who logged entries and has since left.
create or replace function public.bike_people(target_bike_id uuid)
returns table (user_id uuid, username text, role text, status text)
language sql stable security definer set search_path = '' as $$
  select x.user_id, p.username, x.role, x.status
  from (
    select r.user_id, r.role, r.status from public.bike_riders r where r.bike_id = target_bike_id
    union all
    select l.logged_by, 'former', 'left' from (
      select logged_by from public.fuel_logs where bike_id = target_bike_id
      union select logged_by from public.expenses where bike_id = target_bike_id
      union select logged_by from public.trips where bike_id = target_bike_id
    ) l
    where l.logged_by is not null
      and not exists (select 1 from public.bike_riders r where r.bike_id = target_bike_id and r.user_id = l.logged_by)
  ) x
  left join public.profiles p on p.id = x.user_id
  where target_bike_id in (select public.my_bike_ids());
$$;

drop policy if exists "Bikes visible to owner and co-riders" on public.bikes;
create policy "Bikes visible to owner and co-riders" on public.bikes
  for select using (auth.uid() = owner_id or id in (select public.my_bike_ids()));

-- Co-riders see every log on a shared bike and manage only what they logged.
do $$
declare t text; label text;
begin
  foreach t in array array['fuel_logs','expenses','trips'] loop
    label := replace(t, '_', ' ');
    execute format('drop policy if exists %I on public.%I', 'Co-riders can view ' || label, t);
    execute format('create policy %I on public.%I for select using (bike_id in (select public.my_bike_ids()))', 'Co-riders can view ' || label, t);
    execute format('drop policy if exists %I on public.%I', 'Co-riders can add ' || label, t);
    execute format('create policy %I on public.%I for insert with check (logged_by = auth.uid() and bike_id in (select public.my_bike_ids()))', 'Co-riders can add ' || label, t);
    execute format('drop policy if exists %I on public.%I', 'Co-riders can edit their own ' || label, t);
    execute format('create policy %I on public.%I for update using (logged_by = auth.uid() and bike_id in (select public.my_bike_ids())) with check (logged_by = auth.uid() and bike_id in (select public.my_bike_ids()))', 'Co-riders can edit their own ' || label, t);
    execute format('drop policy if exists %I on public.%I', 'Co-riders can delete their own ' || label, t);
    execute format('create policy %I on public.%I for delete using (logged_by = auth.uid() and bike_id in (select public.my_bike_ids()))', 'Co-riders can delete their own ' || label, t);
  end loop;
end $$;

-- 3. Ride cost splitting --------------------------------------------------------
-- split_among: who shares the cost, in equal parts.
-- is_settlement: paid_by handed the money straight to the one person in split_among.
alter table public.ride_expenses add column if not exists split_among uuid[] not null default '{}';
alter table public.ride_expenses add column if not exists is_settlement boolean not null default false;
alter table public.ride_expenses drop constraint if exists ride_expenses_amount_check;
alter table public.ride_expenses add constraint ride_expenses_amount_check check (amount > 0 and amount < 10000000);
create index if not exists ride_expenses_ride_id_idx on public.ride_expenses (ride_id);

create or replace function public.my_joined_ride_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select ride_id from public.ride_members where user_id = auth.uid() and status = 'joined';
$$;

create or replace function public.prepare_ride_expense()
returns trigger language plpgsql security definer set search_path = '' as $$
declare riders uuid[];
begin
  select array_agg(user_id) into riders from (
    select user_id from public.ride_members where ride_id = new.ride_id and status = 'joined'
    union select host_id from public.rides where id = new.ride_id
  ) r;
  new.split_among := array(select distinct unnest(new.split_among));
  if cardinality(new.split_among) = 0 then raise exception 'Choose who shares this cost.'; end if;
  if not (new.split_among <@ riders and new.paid_by = any (riders)) then
    raise exception 'Only riders who joined this ride can share its costs.';
  end if;
  if new.is_settlement and (cardinality(new.split_among) <> 1 or new.paid_by = new.split_among[1]) then
    raise exception 'A repayment goes from one rider to another.';
  end if;
  new.amount := round(new.amount, 2);
  new.split_count := cardinality(new.split_among);
  new.paid_by_name := (select username from public.profiles where id = new.paid_by);
  return new;
end;
$$;
drop trigger if exists trg_prepare_ride_expense on public.ride_expenses;
create trigger trg_prepare_ride_expense before insert on public.ride_expenses for each row execute function public.prepare_ride_expense();

drop policy if exists "Ride expenses visible to ride participants" on public.ride_expenses;
create policy "Ride expenses visible to ride participants" on public.ride_expenses
  for select using (
    ride_id in (select public.my_joined_ride_ids())
    or ride_id in (select id from public.rides where host_id = auth.uid())
  );
-- You add what you paid. A repayment can be recorded by whoever sent or received it.
drop policy if exists "Ride participants can add expenses" on public.ride_expenses;
create policy "Ride participants can add expenses" on public.ride_expenses
  for insert with check (
    (paid_by = auth.uid() or (is_settlement and split_among = array[auth.uid()]))
    and (
      ride_id in (select public.my_joined_ride_ids())
      or ride_id in (select id from public.rides where host_id = auth.uid())
    )
  );
drop policy if exists "Payer can delete their ride expense" on public.ride_expenses;
create policy "Payer can delete their ride expense" on public.ride_expenses
  for delete using (paid_by = auth.uid() or (is_settlement and split_among = array[auth.uid()]));

-- Ride hosts were saved with the name "You", which is what everyone else saw.
update public.ride_members m set username = p.username
  from public.profiles p where p.id = m.user_id and m.username = 'You' and p.username is not null;

-- 4. Expense templates ------------------------------------------------------------
alter table public.expense_templates drop constraint if exists expense_templates_category_check;
alter table public.expense_templates add constraint expense_templates_category_check
  check (category in ('Service','Repair','Insurance','Accessories','Other'));
alter table public.expense_templates drop constraint if exists expense_templates_amount_check;
alter table public.expense_templates add constraint expense_templates_amount_check check (amount > 0);

drop policy if exists "Expense templates managed by bike owner" on public.expense_templates;
create policy "Expense templates managed by bike owner" on public.expense_templates
  for all using (bike_id in (select id from public.bikes where owner_id = auth.uid()))
  with check (bike_id in (select id from public.bikes where owner_id = auth.uid()));
drop policy if exists "Co-riders can view expense templates" on public.expense_templates;
create policy "Co-riders can view expense templates" on public.expense_templates
  for select using (bike_id in (select public.my_bike_ids()));

-- Adds the expense and marks the template used in one step.
create or replace function public.log_expense_template(template_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.expense_templates;
begin
  select * into t from public.expense_templates
    where id = template_id and bike_id in (select public.my_bike_ids()) for update;
  if not found then raise exception 'This regular cost is no longer available.'; end if;
  insert into public.expenses (bike_id, category, amount, note, logged_at, logged_by)
    values (t.bike_id, t.category, t.amount, coalesce(nullif(t.note, ''), t.label), now(), auth.uid());
  update public.expense_templates set last_used_at = now() where id = t.id;
end;
$$;

-- 5. Saved AI chats ------------------------------------------------------------------
-- Each person's chat is private, even on a shared bike.
alter table public.ai_messages add column if not exists user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
alter table public.ai_messages drop constraint if exists ai_messages_bike_id_fkey;
alter table public.ai_messages add constraint ai_messages_bike_id_fkey foreign key (bike_id) references public.bikes(id) on delete cascade;
-- clock_timestamp() keeps a question and its answer in order when both are saved together.
alter table public.ai_messages alter column created_at set default clock_timestamp();
create index if not exists ai_messages_user_bike_idx on public.ai_messages (user_id, bike_id, created_at desc);

drop policy if exists "People manage their own AI chat" on public.ai_messages;
create policy "People manage their own AI chat" on public.ai_messages
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and bike_id in (select public.my_bike_ids()));

-- 6. Access to the functions, and live updates -------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'my_bike_ids()', 'my_joined_ride_ids()', 'my_bike_invites()', 'accept_bike_invite(uuid)',
    'bike_people(uuid)', 'log_expense_template(uuid)'
  ] loop
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  -- The two my_*_ids() helpers stay callable by anon because policies use them.
  foreach f in array array['my_bike_invites()', 'accept_bike_invite(uuid)', 'bike_people(uuid)', 'log_expense_template(uuid)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon';
  end loop;
  foreach f in array array['bike_riders', 'ride_expenses', 'expense_templates'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = f
    ) then
      execute format('alter publication supabase_realtime add table public.%I', f);
    end if;
  end loop;
end $$;

-- ############################################################
-- Part 4 of 4: Security
-- ############################################################
-- ============================================================
-- Locks down who can read and change rider data.
--
-- Deletes no rows. Safe to run twice, and safe to run before or after the
-- other pending migrations (mileage, live positions, sharing).
-- ============================================================

-- 1. Signed-out visitors get nothing ------------------------------------------
-- The app only reads data after sign-in, so the public key alone should not
-- reach any table.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and roles = '{public}' loop
    execute format('alter policy %I on public.%I to authenticated', p.policyname, p.tablename);
  end loop;
end $$;

-- 2. Internal functions stop being callable from outside --------------------------
-- They run with full database rights. Triggers keep working: Postgres does
-- not check this permission when a trigger fires.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'handle_new_user', 'gen_invite_code', 'calc_fuel_mileage', 'recompute_bike_fuel_stats',
        'trg_recompute_fuel_stats', 'bump_bike_odometer_for_trip', 'add_owner_as_rider', 'set_logged_by', 'prepare_ride_expense',
        'rls_auto_enable', 'my_bike_ids', 'my_ride_ids', 'my_joined_ride_ids'
      )
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname <> 'rls_auto_enable' then
      execute format('alter function %s set search_path = ''''', f.sig);
    end if;
    -- Access rules call these three, so signed-in riders still need them.
    if f.proname in ('my_bike_ids', 'my_ride_ids', 'my_joined_ride_ids') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- 3. Usage limits --------------------------------------------------------------------
create table if not exists public.usage_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  window_start timestamptz not null default now(),
  used integer not null default 1,
  primary key (user_id, action)
);
alter table public.usage_limits enable row level security;
revoke all on public.usage_limits from anon, authenticated;

create or replace function public.take_usage(p_action text, p_max integer, p_window interval)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then return false; end if;
  insert into public.usage_limits as u (user_id, action) values (auth.uid(), p_action)
  on conflict (user_id, action) do update set
    used = case when u.window_start < now() - p_window then 1 else least(u.used + 1, p_max + 1) end,
    window_start = case when u.window_start < now() - p_window then now() else u.window_start end
  returning used into n;
  return n <= p_max;
end;
$$;
revoke execute on function public.take_usage(text, integer, interval) from public, anon, authenticated;

-- Called by the ask-ai function with the rider's own sign-in.
create or replace function public.take_ask_ai_turn()
returns boolean language sql security definer set search_path = '' as $$
  select public.take_usage('ask-ai', 20, interval '1 hour');
$$;
revoke execute on function public.take_ask_ai_turn() from public, anon;
grant execute on function public.take_ask_ai_turn() to authenticated;

-- 4. Finding a rider to invite ----------------------------------------------------------
-- Needs sign-in and is limited, so nobody can walk through phone numbers.
-- Phone numbers match however they were typed (+91 98… or 98…). If two
-- accounts claim one number, neither is returned.
create or replace function public.find_profile_for_invite(query text)
returns table (id uuid, username text, invite_code text)
language plpgsql security definer set search_path = '' as $$
declare digits text := right(regexp_replace(coalesce(query, ''), '\D', '', 'g'), 10);
begin
  if not public.take_usage('invite-lookup', 20, interval '1 hour') then
    raise exception 'Too many searches. Please try again in an hour.';
  end if;
  return query
    select p.id, p.username, p.invite_code from public.profiles p
    where p.invite_code = upper(trim(find_profile_for_invite.query));
  if found or length(digits) < 10 then return; end if;
  return query
    select (array_agg(p.id))[1], min(p.username), min(p.invite_code)
    from public.profiles p
    where right(regexp_replace(p.phone, '\D', '', 'g'), 10) = digits
    having count(*) = 1;
end;
$$;
revoke execute on function public.find_profile_for_invite(text) from public, anon;
grant execute on function public.find_profile_for_invite(text) to authenticated;

-- 5. Profiles: only the name and phone number are the rider's to change -----------------------
revoke insert, update, delete on public.profiles from authenticated;
grant update (username, phone) on public.profiles to authenticated;

-- 6. Rides -------------------------------------------------------------------------------
-- Before this, someone invited to one ride could point their membership at
-- any other ride, or make themselves host of a ride they were invited to.
revoke update on public.ride_members from authenticated;
grant update (status) on public.ride_members to authenticated;
revoke update on public.rides from authenticated;
grant update (name, status) on public.rides to authenticated;

-- Declining an invite ends access to the ride.
create or replace function public.my_ride_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select ride_id from public.ride_members where user_id = auth.uid() and status <> 'declined';
$$;

drop policy if exists "Members can update their own ride's status transitions" on public.rides;
drop policy if exists "Joined riders can start the ride" on public.rides;
create policy "Joined riders can start the ride" on public.rides
  for update to authenticated
  using (id in (select public.my_joined_ride_ids()) and status in ('planning', 'active'))
  with check (id in (select public.my_joined_ride_ids()) and status = 'active');

-- A host can invite riders, but only the rider can accept.
drop policy if exists "Host can add/manage members" on public.ride_members;
drop policy if exists "Host can invite riders" on public.ride_members;
create policy "Host can invite riders" on public.ride_members
  for insert to authenticated with check (
    ride_id in (select id from public.rides where host_id = (select auth.uid()))
    and (status = 'invited' or user_id = (select auth.uid()))
  );
drop policy if exists "Host can invite a rider again" on public.ride_members;
create policy "Host can invite a rider again" on public.ride_members
  for update to authenticated
  using (ride_id in (select id from public.rides where host_id = (select auth.uid())))
  with check (
    ride_id in (select id from public.rides where host_id = (select auth.uid()))
    and (status = 'invited' or user_id = (select auth.uid()))
  );
drop policy if exists "Host can remove riders" on public.ride_members;
create policy "Host can remove riders" on public.ride_members
  for delete to authenticated
  using (ride_id in (select id from public.rides where host_id = (select auth.uid())));

-- 7. Ride calls and SOS alerts: riders who joined the ride only ----------------------------
-- Applies to private Realtime channels named "ride-call:<ride>" and
-- "ride-sos:<ride>".
drop policy if exists "Joined riders can listen on ride channels" on realtime.messages;
create policy "Joined riders can listen on ride channels" on realtime.messages
  for select to authenticated using (
    split_part((select realtime.topic()), ':', 1) in ('ride-call', 'ride-sos')
    and split_part((select realtime.topic()), ':', 2) in (select r::text from public.my_joined_ride_ids() r)
  );
drop policy if exists "Joined riders can send on ride channels" on realtime.messages;
create policy "Joined riders can send on ride channels" on realtime.messages
  for insert to authenticated with check (
    split_part((select realtime.topic()), ':', 1) in ('ride-call', 'ride-sos')
    and split_part((select realtime.topic()), ':', 2) in (select r::text from public.my_joined_ride_ids() r)
  );

-- 8. Files --------------------------------------------------------------------------------
-- Photos still open by their own address. What stops is listing every
-- rider's photos, and uploading into another rider's folder.
drop policy if exists "Bike photos are publicly readable" on storage.objects;
drop policy if exists "Authenticated users can upload bike photos" on storage.objects;
drop policy if exists "Riders manage their own bike photos" on storage.objects;
create policy "Riders manage their own bike photos" on storage.objects
  for all to authenticated
  using (bucket_id = 'bike-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'bike-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

update storage.buckets
  set file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
  where id in ('bike-photos', 'vault-files');

-- 9. Indexes the access rules and lists rely on --------------------------------------------------
create index if not exists bikes_owner_id_idx on public.bikes (owner_id);
create index if not exists fuel_logs_bike_id_idx on public.fuel_logs (bike_id);
create index if not exists expenses_bike_id_idx on public.expenses (bike_id);
create index if not exists trips_bike_id_idx on public.trips (bike_id);
create index if not exists documents_bike_id_idx on public.documents (bike_id);
create index if not exists reminders_bike_id_idx on public.reminders (bike_id);
create index if not exists rides_host_id_idx on public.rides (host_id);
create index if not exists ride_members_user_id_idx on public.ride_members (user_id);
create index if not exists ride_stops_ride_id_idx on public.ride_stops (ride_id);

-- ============================================================
-- Checks
-- ============================================================
grant select, insert, update, delete on public.odometer_readings to authenticated;

do $$
declare r record; now_n bigint;
begin
  for r in select what, n from before_update_2026_12_30.record_counts loop
    execute 'select count(*) from ' || r.what into now_n;
    if now_n < r.n then
      raise exception 'Stopped, nothing was changed. Records would go missing from %: % before, % now', r.what, r.n, now_n;
    end if;
  end loop;
end $$;

commit;

select 'Update finished. All records are still there.' as result;
