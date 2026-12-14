-- BullsLedger workspace sharing
-- Run after supabase-security.sql in the Supabase SQL Editor.
-- Share links expose only the workspace snapshot selected by the owner.

create table if not exists public.journal_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id text not null,
  token text not null unique,
  title text not null default 'Shared journal',
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists journal_shares_owner_idx on public.journal_shares(owner_id);
create index if not exists journal_shares_token_idx on public.journal_shares(token);

alter table public.journal_shares enable row level security;
alter table public.journal_shares force row level security;
revoke all on table public.journal_shares from anon;
revoke all on table public.journal_shares from authenticated;
grant select, insert, update, delete on table public.journal_shares to authenticated;

drop policy if exists "journal_shares_owner_all" on public.journal_shares;
create policy "journal_shares_owner_all"
  on public.journal_shares
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create table if not exists public.journal_share_comments (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.journal_shares(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid references public.journal_share_comments(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.journal_share_comments add column if not exists original_body text;

create index if not exists journal_share_comments_share_idx on public.journal_share_comments(share_id, created_at);
alter table public.journal_share_comments enable row level security;
alter table public.journal_share_comments force row level security;
revoke all on table public.journal_share_comments from anon;
revoke all on table public.journal_share_comments from authenticated;

create table if not exists public.journal_share_ratings (
  share_id uuid not null references public.journal_shares(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stars integer not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (share_id, user_id)
);

alter table public.journal_share_ratings enable row level security;
alter table public.journal_share_ratings force row level security;
revoke all on table public.journal_share_ratings from anon;
revoke all on table public.journal_share_ratings from authenticated;

create table if not exists public.journal_share_comment_likes (
  comment_id uuid not null references public.journal_share_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

alter table public.journal_share_comment_likes enable row level security;
alter table public.journal_share_comment_likes force row level security;
revoke all on table public.journal_share_comment_likes from anon;
revoke all on table public.journal_share_comment_likes from authenticated;

create or replace function public.get_public_journal_share(p_token text)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  with owner_info as (
    select
      s.id as share_id,
      jsonb_build_object(
        'display_name', coalesce(nullif(u.raw_user_meta_data->>'display_name',''), 'Trader'),
        'account_id', (select p.account_id from public.account_profiles p where p.user_id = s.owner_id),
        'avatar_url', coalesce(nullif(p.avatar_url,''), nullif(u.raw_user_meta_data->>'avatar_url',''), nullif(u.raw_user_meta_data->>'picture',''))
      ) as owner
    from public.journal_shares s
    left join auth.users u on u.id = s.owner_id
    left join public.account_profiles p on p.user_id = s.owner_id
  )
  select jsonb_build_object(
    'id', s.id,
    'title', s.title,
    'workspace_id', s.workspace_id,
    'snapshot', jsonb_set(coalesce(s.snapshot, '{}'::jsonb), '{owner}', oi.owner, true),
    'updated_at', s.updated_at
  )
  from public.journal_shares s
  left join owner_info oi on oi.share_id = s.id
  where s.token = trim(p_token)
    and s.revoked_at is null;
$$;

create or replace function public.get_public_share_social(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_share_id uuid;
begin
  select id into v_share_id from public.journal_shares
  where token = trim(p_token) and revoked_at is null;
  if v_share_id is null then return null; end if;
  return jsonb_build_object(
    'rating', jsonb_build_object(
      'average', coalesce((select round(avg(stars)::numeric, 1) from public.journal_share_ratings where share_id = v_share_id), 0),
      'count', (select count(*) from public.journal_share_ratings where share_id = v_share_id),
      'mine', (select stars from public.journal_share_ratings where share_id = v_share_id and user_id = auth.uid())
    ),
    'comments', coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'user_id', c.user_id,
      'parent_id', c.parent_id,
      'body', c.body,
      'original_body', c.original_body,
      'edited', (c.updated_at > c.created_at),
      'display_name', coalesce(nullif(u.raw_user_meta_data->>'display_name',''), 'Trader'),
      'account_id', (select p.account_id from public.account_profiles p where p.user_id = c.user_id),
      'avatar_url', coalesce((select nullif(p.avatar_url,'') from public.account_profiles p where p.user_id=c.user_id), nullif(u.raw_user_meta_data->>'avatar_url',''), nullif(u.raw_user_meta_data->>'picture','')),
      'created_at', c.created_at,
      'likes', (select count(*) from public.journal_share_comment_likes l where l.comment_id = c.id),
      'liked', exists(select 1 from public.journal_share_comment_likes l where l.comment_id = c.id and l.user_id = auth.uid()),
      'can_delete', (c.user_id = auth.uid() or exists(select 1 from public.journal_shares owner_check where owner_check.id = v_share_id and owner_check.owner_id = auth.uid()))
    ) order by c.created_at asc) from public.journal_share_comments c join auth.users u on u.id = c.user_id where c.share_id = v_share_id), '[]'::jsonb)
  );
end;
$$;

create or replace function public.edit_public_share_comment(p_token text, p_comment_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_share_id uuid; v_comment public.journal_share_comments;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if char_length(trim(p_body)) < 1 then raise exception 'Comment cannot be empty'; end if;
  select id into v_share_id from public.journal_shares where token=trim(p_token) and revoked_at is null;
  if v_share_id is null then raise exception 'Share not found'; end if;
  update public.journal_share_comments
    set original_body=coalesce(original_body,body), body=left(trim(p_body),2000), updated_at=now()
    where id=p_comment_id and share_id=v_share_id and user_id=auth.uid()
    returning * into v_comment;
  if v_comment.id is null then raise exception 'Only the comment author can edit this comment'; end if;
  return jsonb_build_object('id',v_comment.id,'edited',true);
end;
$$;

create or replace function public.delete_public_share_comment(p_token text, p_comment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_share_id uuid; v_comment_user uuid; v_owner_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select id, owner_id into v_share_id, v_owner_id from public.journal_shares
    where token = trim(p_token) and revoked_at is null;
  if v_share_id is null then raise exception 'Share not found'; end if;
  select user_id into v_comment_user from public.journal_share_comments
    where id = p_comment_id and share_id = v_share_id;
  if v_comment_user is null then raise exception 'Comment not found'; end if;
  if v_comment_user <> auth.uid() and v_owner_id <> auth.uid() then raise exception 'Only the author or share owner can delete this comment'; end if;
  delete from public.journal_share_comments where id = p_comment_id and share_id = v_share_id;
  return jsonb_build_object('deleted', true);
end;
$$;

create or replace function public.create_public_share_comment(p_token text, p_body text, p_parent_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_share_id uuid; v_comment public.journal_share_comments;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select id into v_share_id from public.journal_shares where token = trim(p_token) and revoked_at is null;
  if v_share_id is null then raise exception 'Share not found'; end if;
  if p_parent_id is not null and not exists(select 1 from public.journal_share_comments where id=p_parent_id and share_id=v_share_id) then raise exception 'Invalid reply'; end if;
  insert into public.journal_share_comments(share_id,user_id,parent_id,body) values(v_share_id,auth.uid(),p_parent_id,left(trim(p_body),2000)) returning * into v_comment;
  return jsonb_build_object('id',v_comment.id);
end;
$$;

create or replace function public.rate_public_share(p_token text, p_stars integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_share_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_stars < 1 or p_stars > 5 then raise exception 'Rating must be 1 to 5'; end if;
  select id into v_share_id from public.journal_shares where token=trim(p_token) and revoked_at is null;
  if v_share_id is null then raise exception 'Share not found'; end if;
  insert into public.journal_share_ratings(share_id,user_id,stars,updated_at) values(v_share_id,auth.uid(),p_stars,now())
    on conflict (share_id,user_id) do update set stars=excluded.stars,updated_at=now();
  return public.get_public_share_social(p_token);
end;
$$;

create or replace function public.toggle_public_share_comment_like(p_token text, p_comment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_share_id uuid; v_liked boolean;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select id into v_share_id from public.journal_shares where token=trim(p_token) and revoked_at is null;
  if v_share_id is null or not exists(select 1 from public.journal_share_comments where id=p_comment_id and share_id=v_share_id) then raise exception 'Comment not found'; end if;
  if exists(select 1 from public.journal_share_comment_likes where comment_id=p_comment_id and user_id=auth.uid()) then
    delete from public.journal_share_comment_likes where comment_id=p_comment_id and user_id=auth.uid(); v_liked=false;
  else
    insert into public.journal_share_comment_likes(comment_id,user_id) values(p_comment_id,auth.uid()); v_liked=true;
  end if;
  return jsonb_build_object('liked',v_liked);
end;
$$;

grant execute on function public.get_public_journal_share(text) to anon, authenticated;
grant execute on function public.get_public_share_social(text) to anon, authenticated;
grant execute on function public.create_public_share_comment(text,text,uuid) to authenticated;
grant execute on function public.delete_public_share_comment(text,uuid) to authenticated;
grant execute on function public.edit_public_share_comment(text,uuid,text) to authenticated;
grant execute on function public.rate_public_share(text,integer) to authenticated;
grant execute on function public.toggle_public_share_comment_like(text,uuid) to authenticated;
