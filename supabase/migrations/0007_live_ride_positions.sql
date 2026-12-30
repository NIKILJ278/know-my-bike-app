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
