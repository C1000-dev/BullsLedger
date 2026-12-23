create extension if not exists pgcrypto with schema extensions;

-- Stable public account IDs for BullsLedger.
-- The first account by creation time receives [ID: 1]. Every other account receives
-- a unique, non-editable eight-character public ID generated in the database.

create table if not exists public.account_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_id text not null unique check (account_id = '1' or account_id ~ '^[A-Z0-9]{8}$'),
  avatar_url text,
  created_at timestamptz not null default now()
);

alter table public.account_profiles add column if not exists avatar_url text;

alter table public.account_profiles enable row level security;
alter table public.account_profiles force row level security;
revoke all on table public.account_profiles from anon;
revoke all on table public.account_profiles from authenticated;

create or replace function public.allocate_account_id(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id text;
  v_owner uuid;
begin
  select account_id into v_id from public.account_profiles where user_id = p_user_id;
  if v_id is not null then return v_id; end if;

  select id into v_owner from auth.users order by created_at asc, id asc limit 1;
  if p_user_id = v_owner and not exists (select 1 from public.account_profiles where account_id = '1') then
    v_id := '1';
  else
    loop
      v_id := upper(substr(encode(extensions.gen_random_bytes(6), 'base64'), 1, 8));
      v_id := regexp_replace(v_id, '[^A-Z0-9]', 'A', 'g');
      exit when v_id <> '1' and not exists (select 1 from public.account_profiles where account_id = v_id);
    end loop;
  end if;

  insert into public.account_profiles(user_id, account_id) values (p_user_id, v_id)
  on conflict (user_id) do nothing;
  select account_id into v_id from public.account_profiles where user_id = p_user_id;
  return v_id;
end;
$$;

create or replace function public.get_my_account_profile()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  v_id := public.allocate_account_id(auth.uid());
  return jsonb_build_object(
    'account_id', v_id,
    'avatar_url', (select nullif(p.avatar_url,'') from public.account_profiles p where p.user_id=auth.uid())
  );
end;
$$;

revoke execute on function public.get_my_account_profile() from public, anon, authenticated;
grant execute on function public.get_my_account_profile() to authenticated;

create or replace function public.set_my_profile_avatar(p_avatar_url text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_avatar_url is not null and (
    char_length(p_avatar_url) > 500000 or
    p_avatar_url !~ '^data:image/(jpeg|png|webp);base64,'
  ) then
    raise exception 'Profile picture format or size is not supported';
  end if;
  perform public.allocate_account_id(auth.uid());
  update public.account_profiles
    set avatar_url = nullif(trim(p_avatar_url), '')
    where user_id = auth.uid();
  return public.get_my_account_profile();
end;
$$;

revoke execute on function public.set_my_profile_avatar(text) from public, anon, authenticated;
grant execute on function public.set_my_profile_avatar(text) to authenticated;
revoke execute on function public.allocate_account_id(uuid) from public, anon, authenticated;

-- Backfill current users once. The earliest existing user gets ID 1.
do $$
declare r record;
begin
  for r in select id from auth.users order by created_at asc, id asc loop
    perform public.allocate_account_id(r.id);
  end loop;
end;
$$;

create or replace function public.account_profiles_after_auth_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.allocate_account_id(new.id);
  return new;
end;
$$;

drop trigger if exists account_profiles_after_auth_insert on auth.users;
create trigger account_profiles_after_auth_insert
after insert on auth.users
for each row execute function public.account_profiles_after_auth_insert();

revoke execute on function public.account_profiles_after_auth_insert() from public, anon, authenticated;

-- Expose the stable ID in public share comments without exposing email addresses.
-- Run this block after the existing share-feature.sql migration.
