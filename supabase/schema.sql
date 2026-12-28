-- ============================================================
-- Know My Bike — complete database schema
-- Run this whole file once in Supabase SQL Editor (Dashboard > SQL Editor).
-- Safe to re-run any time — every statement is idempotent.
-- ============================================================

-- 1. PROFILES ---------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  email text,
  phone text,
  invite_code text unique,
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Profiles are viewable by owner" on public.profiles;
create policy "Profiles are viewable by owner" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "Profiles are editable by owner" on public.profiles;
create policy "Profiles are editable by owner" on public.profiles
  for update using (auth.uid() = id);
drop policy if exists "Profiles are insertable by owner" on public.profiles;
create policy "Profiles are insertable by owner" on public.profiles
  for insert with check (auth.uid() = id);

create or replace function public.gen_invite_code()
returns text as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i int;
begin
  for i in 1..6 loop
    code := code || substr(chars, floor(random() * length(chars) + 1)::int, 1);
  end loop;
  return code;
end;
$$ language plpgsql;

-- Auto-create a profile row (with a fresh invite code) whenever a new
-- auth user signs up.
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username, email, invite_code)
  values (new.id, coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), new.email, public.gen_invite_code())
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Backfill invite codes for any existing profiles that don't have one yet.
update public.profiles set invite_code = public.gen_invite_code() where invite_code is null;

-- Privacy-safe lookup used by the Ride invite flow: returns only
-- id/username/invite_code for an exact phone or invite-code match,
-- without opening up full profile SELECT access to everyone.
create or replace function public.find_profile_for_invite(query text)
returns table(id uuid, username text, invite_code text) as $$
  select id, username, invite_code from public.profiles
    where phone = query or invite_code = upper(query)
    limit 1;
$$ language sql security definer;

grant execute on function public.find_profile_for_invite(text) to authenticated;

-- 2. BIKES --------------------------------------------------------------
create table if not exists public.bikes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade not null,
  name text not null,
  make text,
  photo_url text,
  odometer_km numeric default 0,
  avg_mileage numeric,
  tank_capacity_l numeric check (tank_capacity_l is null or (tank_capacity_l > 0 and tank_capacity_l <= 100)),
  monthly_budget numeric,
  created_at timestamptz default now()
);

alter table public.bikes enable row level security;
drop policy if exists "Bikes are managed by owner" on public.bikes;
create policy "Bikes are managed by owner" on public.bikes
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- 3. FUEL LOGS ------------------------------------------------------------
create table if not exists public.fuel_logs (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid references public.bikes(id) on delete cascade not null,
  litres numeric not null,
  amount numeric not null,
  odometer_km numeric not null,
  full_tank boolean default true,
  mileage numeric,
  logged_at timestamptz default now(),
  created_at timestamptz default now()
);

alter table public.fuel_logs enable row level security;
drop policy if exists "Fuel logs are managed by bike owner" on public.fuel_logs;
create policy "Fuel logs are managed by bike owner" on public.fuel_logs
  for all using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()));

-- Mileage (full-to-full method, weighted average) — see migrations/0005_rework_mileage.sql
create or replace function public.recompute_bike_fuel_stats(target_bike_id uuid)
returns void
language plpgsql
security definer
as $function$
declare
  r record;
  prev_odometer numeric;
  accumulated_litres numeric := 0;
  has_anchor boolean := false;
  seg_mileage numeric;
  first_odometer numeric;
  first_litres numeric := 0;
  last_odometer numeric;
  sum_litres numeric := 0;
  overall numeric := null;
begin
  for r in
    select id, litres, odometer_km, full_tank
    from public.fuel_logs
    where bike_id = target_bike_id
    order by odometer_km asc, created_at asc
  loop
    -- Whole-log totals: every fill counts, full tank or not.
    if first_odometer is null then
      first_odometer := r.odometer_km;
      first_litres := coalesce(r.litres, 0);
    end if;
    last_odometer := r.odometer_km;
    sum_litres := sum_litres + coalesce(r.litres, 0);

    -- Per-fill figure stays full-to-full (partials included in the litres).
    accumulated_litres := accumulated_litres + coalesce(r.litres, 0);
    seg_mileage := null;
    if r.full_tank then
      if has_anchor and r.odometer_km > prev_odometer and accumulated_litres > 0 then
        seg_mileage := round((r.odometer_km - prev_odometer) / accumulated_litres, 2);
      end if;
      prev_odometer := r.odometer_km;
      accumulated_litres := 0;
      has_anchor := true;
    end if;

    update public.fuel_logs set mileage = seg_mileage
      where id = r.id and mileage is distinct from seg_mileage;
  end loop;

  -- Bike mileage = total distance between first and latest fill divided by
  -- all litres added after the first fill (the first fill's fuel was burned
  -- before the first reading).
  if first_odometer is not null
     and last_odometer > first_odometer
     and (sum_litres - first_litres) > 0 then
    overall := round((last_odometer - first_odometer) / (sum_litres - first_litres), 2);
  end if;

  update public.bikes b
    set odometer_km = greatest(coalesce(b.odometer_km, 0), coalesce(last_odometer, 0)),
        avg_mileage = overall
  where b.id = target_bike_id;
end;
$function$;

create or replace function public.trg_recompute_fuel_stats()
returns trigger
language plpgsql
security definer
as $function$
begin
  -- recompute updates fuel_logs rows, which would re-fire this trigger;
  -- skip nested firings.
  if pg_trigger_depth() > 1 then
    if (tg_op = 'DELETE') then return old; end if;
    return new;
  end if;
  if (tg_op = 'DELETE') then
    perform public.recompute_bike_fuel_stats(old.bike_id);
    return old;
  end if;
  perform public.recompute_bike_fuel_stats(new.bike_id);
  if (tg_op = 'UPDATE' and old.bike_id is distinct from new.bike_id) then
    perform public.recompute_bike_fuel_stats(old.bike_id);
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_calc_fuel_mileage on public.fuel_logs;
drop trigger if exists trg_fuel_stats_after_change on public.fuel_logs;
create trigger trg_fuel_stats_after_change
  after insert or delete or update on public.fuel_logs
  for each row execute function public.trg_recompute_fuel_stats();

do $$
declare b record;
begin
  for b in select distinct bike_id from public.fuel_logs loop
    perform public.recompute_bike_fuel_stats(b.bike_id);
  end loop;
end $$;

-- 4. EXPENSES ---------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid references public.bikes(id) on delete cascade not null,
  category text not null check (category in ('Service','Repair','Insurance','Accessories','Other')),
  amount numeric not null,
  note text,
  logged_at timestamptz default now(),
  created_at timestamptz default now()
);

alter table public.expenses enable row level security;
drop policy if exists "Expenses are managed by bike owner" on public.expenses;
create policy "Expenses are managed by bike owner" on public.expenses
  for all using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()));

-- 5. TRIPS --------------------------------------------------------------------
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid references public.bikes(id) on delete cascade not null,
  title text not null,
  distance_km numeric not null,
  duration_min integer,
  start_place text,
  end_place text,
  start_lat numeric,
  start_lng numeric,
  end_lat numeric,
  end_lng numeric,
  logged_at timestamptz default now(),
  created_at timestamptz default now()
);

alter table public.trips enable row level security;
drop policy if exists "Trips are managed by bike owner" on public.trips;
create policy "Trips are managed by bike owner" on public.trips
  for all using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()));

-- 6. DOCUMENTS (Vault) --------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid references public.bikes(id) on delete cascade not null,
  doc_type text not null check (doc_type in ('Insurance','RC','PUC','License','Other')),
  doc_number text,
  expiry_date date,
  file_url text,
  created_at timestamptz default now()
);

alter table public.documents enable row level security;
drop policy if exists "Documents are managed by bike owner" on public.documents;
create policy "Documents are managed by bike owner" on public.documents
  for all using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()));

-- 7. REMINDERS ------------------------------------------------------------------
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  bike_id uuid references public.bikes(id) on delete cascade not null,
  title text not null,
  due_date date,
  due_km numeric,
  done boolean default false,
  created_at timestamptz default now()
);

alter table public.reminders enable row level security;
drop policy if exists "Reminders are managed by bike owner" on public.reminders;
create policy "Reminders are managed by bike owner" on public.reminders
  for all using (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.bikes b where b.id = bike_id and b.owner_id = auth.uid()));

-- 8. RIDES (group rides + live "Let's Connect" voice) --------------------------
create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  host_id uuid references auth.users(id) on delete cascade not null,
  name text not null default 'Group Ride',
  status text not null default 'planning' check (status in ('planning','active','ended')),
  created_at timestamptz default now()
);

alter table public.rides enable row level security;

create table if not exists public.ride_members (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid references public.rides(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  username text,
  status text not null default 'invited' check (status in ('invited','joined','declined')),
  created_at timestamptz default now(),
  unique (ride_id, user_id)
);

alter table public.ride_members enable row level security;

create table if not exists public.ride_stops (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid references public.rides(id) on delete cascade not null,
  label text not null,
  lat numeric not null,
  lng numeric not null,
  order_index integer not null default 0,
  added_by uuid references auth.users(id),
  created_at timestamptz default now()
);

alter table public.ride_stops enable row level security;

-- A policy on ride_members that queries ride_members again inside its own
-- USING clause causes Postgres to detect infinite recursion — this was a
-- real bug: it made any query touching ride_members fail with a 500
-- error (including simply loading your Rides list). Moving the lookup
-- into a SECURITY DEFINER function breaks the cycle, since the function
-- runs as an independent query rather than being inlined into the same
-- row-security check.
create or replace function public.my_ride_ids()
returns setof uuid
language sql
security definer
stable
as $$
  select ride_id from public.ride_members where user_id = auth.uid();
$$;

create or replace function public.my_joined_ride_ids()
returns setof uuid
language sql
security definer
stable
as $$
  select ride_id from public.ride_members where user_id = auth.uid() and status = 'joined';
$$;

grant execute on function public.my_ride_ids() to authenticated;
grant execute on function public.my_joined_ride_ids() to authenticated;

drop policy if exists "Rides visible to host and members" on public.rides;
create policy "Rides visible to host and members" on public.rides
  for select using (
    host_id = auth.uid()
    or id in (select public.my_ride_ids())
  );
drop policy if exists "Rides manageable by host" on public.rides;
create policy "Rides manageable by host" on public.rides
  for all using (host_id = auth.uid()) with check (host_id = auth.uid());
drop policy if exists "Members can update their own ride's status transitions" on public.rides;
create policy "Members can update their own ride's status transitions" on public.rides
  for update using (id in (select public.my_ride_ids()));

drop policy if exists "Ride members can view membership for their rides" on public.ride_members;
create policy "Ride members can view membership for their rides" on public.ride_members
  for select using (
    user_id = auth.uid()
    or ride_id in (select public.my_ride_ids())
    or ride_id in (select id from public.rides where host_id = auth.uid())
  );
drop policy if exists "Host can add/manage members" on public.ride_members;
create policy "Host can add/manage members" on public.ride_members
  for all using (
    ride_id in (select id from public.rides where host_id = auth.uid())
  ) with check (
    ride_id in (select id from public.rides where host_id = auth.uid())
  );
drop policy if exists "Invited users can update their own membership (accept/decline)" on public.ride_members;
create policy "Invited users can update their own membership (accept/decline)" on public.ride_members
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Ride stops visible to ride members" on public.ride_stops;
create policy "Ride stops visible to ride members" on public.ride_stops
  for select using (
    ride_id in (select public.my_ride_ids())
    or ride_id in (select id from public.rides where host_id = auth.uid())
  );
drop policy if exists "Ride members can add/manage stops" on public.ride_stops;
create policy "Ride members can add/manage stops" on public.ride_stops
  for all using (
    ride_id in (select public.my_joined_ride_ids())
    or ride_id in (select id from public.rides where host_id = auth.uid())
  ) with check (
    ride_id in (select public.my_joined_ride_ids())
    or ride_id in (select id from public.rides where host_id = auth.uid())
  );

-- 9. REALTIME -------------------------------------------------------------------
-- Enable realtime replication so the app updates live across devices.
-- (Adding a table that's already in the publication throws an error, so
-- this only adds tables that aren't already members.)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'bikes','fuel_logs','expenses','trips','documents','reminders',
    'rides','ride_members','ride_stops'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

-- 10. STORAGE (bike photos & document uploads) -----------------------------------
insert into storage.buckets (id, name, public) values ('bike-photos', 'bike-photos', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('vault-files', 'vault-files', false)
  on conflict (id) do nothing;

drop policy if exists "Bike photos are publicly readable" on storage.objects;
create policy "Bike photos are publicly readable" on storage.objects
  for select using (bucket_id = 'bike-photos');
drop policy if exists "Authenticated users can upload bike photos" on storage.objects;
create policy "Authenticated users can upload bike photos" on storage.objects
  for insert with check (bucket_id = 'bike-photos' and auth.role() = 'authenticated');
drop policy if exists "Owners can manage their vault files" on storage.objects;
create policy "Owners can manage their vault files" on storage.objects
  for all using (bucket_id = 'vault-files' and auth.uid()::text = (storage.foldername(name))[1]);

-- 10. LIVE RIDE POSITIONS (same as migrations/0007_live_ride_positions.sql) -----
-- Latest position only, visible to riders who joined, deleted when the ride ends.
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
