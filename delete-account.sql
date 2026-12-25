-- Lets a signed-in user delete their OWN account. Run once in Supabase: SQL Editor > New query > Run.
-- Their journal, profile, shared journals, comments, ratings and likes are removed with it (on delete cascade).
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end; $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
