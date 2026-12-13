-- Fix "infinite recursion detected in policy for relation profiles".
--
-- 290 wrote the profiles read policy with (select ...) subqueries. The old
-- "Users: update own safe fields" check reads public.profiles in a subquery,
-- so every UPDATE on profiles expanded the read policy inside itself and
-- Postgres refused it: owners could not save feature access, roles or status.
-- The read policy now calls its helpers directly (no subqueries), and the
-- self-update check uses a security-definer helper instead of reading the
-- table, so neither policy can nest the other again.

begin;
set local lock_timeout = '5s';

drop policy if exists "Staff: read profiles; everyone: own profile" on public.profiles;
create policy "Staff: read profiles; everyone: own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.current_user_is_active_staff());

create or replace function public.own_profile_role_status_unchanged(p_role text, p_status text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid()
       and role is not distinct from p_role
       and status is not distinct from p_status
  );
$$;

revoke all on function public.own_profile_role_status_unchanged(text, text) from public, anon, authenticated;
grant execute on function public.own_profile_role_status_unchanged(text, text) to authenticated;

drop policy if exists "Users: update own safe fields" on public.profiles;
create policy "Users: update own safe fields"
  on public.profiles for update
  using (auth.uid() = id)
  with check (public.own_profile_role_status_unchanged(role, status));

notify pgrst, 'reload schema';

commit;
