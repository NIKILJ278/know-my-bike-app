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
