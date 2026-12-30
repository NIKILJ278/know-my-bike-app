-- ============================================================
-- What Google Play asks of an app with accounts, AI answers and group rides:
--   1. Riders can delete their account from inside the app.
--   2. Riders can report an AI answer or another rider.
--
-- Changes no existing records. Safe to run twice.
-- ============================================================

-- 1. Reports -------------------------------------------------------------------
-- Riders can only add reports. Read them in Supabase > Table Editor > reports.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid default auth.uid() references auth.users(id) on delete set null,
  kind text not null check (kind in ('ai_answer', 'rider')),
  subject_user uuid references auth.users(id) on delete set null,
  ride_id uuid references public.rides(id) on delete set null,
  content text check (length(content) <= 8000),
  reason text check (length(reason) <= 1000),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant insert (kind, subject_user, ride_id, content, reason) on public.reports to authenticated;

create or replace function public.limit_reports()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.reports where reporter = new.reporter and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have sent a lot of reports today. Please try again tomorrow.';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_reports() from public, anon, authenticated;
drop trigger if exists trg_limit_reports on public.reports;
create trigger trg_limit_reports before insert on public.reports for each row execute function public.limit_reports();

drop policy if exists "Riders can send reports" on public.reports;
create policy "Riders can send reports" on public.reports
  for insert to authenticated with check (reporter = (select auth.uid()));

-- 2. Deleting an account --------------------------------------------------------
-- Deletes the signed-in rider and everything that belongs to them. The app
-- removes their photos and papers from storage first, because Supabase only
-- lets files be deleted through its storage service.
-- Call with confirm = false to check that it is available without deleting.
create or replace function public.delete_my_account(confirm boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c record;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  if confirm is not true then return true; end if;

  -- What this rider paid on other people's rides.
  if to_regclass('public.ride_expenses') is not null then
    delete from public.ride_expenses where paid_by = me;
  end if;

  -- Entries they made on a shared bike or ride stay with it, without their name.
  for c in
    select table_name, column_name from information_schema.columns
    where table_schema = 'public'
      and (table_name, column_name) in (('fuel_logs', 'logged_by'), ('expenses', 'logged_by'), ('trips', 'logged_by'), ('ride_stops', 'added_by'))
  loop
    execute format('update public.%I set %I = null where %I = $1', c.table_name, c.column_name, c.column_name) using me;
  end loop;

  -- Profile, bikes, logs, papers, rides, chats and positions go with it.
  delete from auth.users where id = me;
  return true;
end;
$$;
revoke execute on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;
