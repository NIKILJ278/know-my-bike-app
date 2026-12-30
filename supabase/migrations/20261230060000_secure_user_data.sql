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
