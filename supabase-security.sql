-- BullsLedger database hardening
-- Run this in the Supabase SQL Editor for the project used by BullsLedger.
-- The browser only uses the public/anon key. Never put a service_role key in the site.

create table if not exists public.journals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.journals enable row level security;
alter table public.journals force row level security;

revoke all on table public.journals from anon;
revoke all on table public.journals from authenticated;
grant select, insert, update on table public.journals to authenticated;

drop policy if exists "journals_select_own" on public.journals;
drop policy if exists "journals_insert_own" on public.journals;
drop policy if exists "journals_update_own" on public.journals;

create policy "journals_select_own"
  on public.journals
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "journals_insert_own"
  on public.journals
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "journals_update_own"
  on public.journals
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists journals_user_id_idx on public.journals (user_id);
