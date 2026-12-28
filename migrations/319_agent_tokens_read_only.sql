-- Outside AI agents (MCP, /api/mcp) sign in through Supabase's OAuth server.
-- Their tokens carry a client_id claim; the app's own sessions never do.
-- PostgREST calls restrict_agent_tokens() before every request: for an agent
-- token it makes the whole transaction read-only, so no table write and no
-- RPC, security definer ones included, can change anything. Postgres refuses to
-- switch such a transaction back once it has started reading.
-- It also refuses an agent token that does not come through the MCP server, which
-- proves itself with a secret header. Otherwise the token could read everything
-- the Viewer account can, such as salaries and dish costs, around the MCP tools.
-- Every other request only pays for one settings lookup.
begin;
set local lock_timeout = '5s';

create table if not exists public.agent_gateway (
  id boolean primary key default true check (id),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
alter table public.agent_gateway enable row level security;
revoke all on table public.agent_gateway from public, anon, authenticated, service_role;

-- The MCP server registers the hash of its own secret (api/assistant/_lib/mcp.js).
create or replace function public.register_agent_gateway(p_secret_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.agent_gateway (id, secret_hash) values (true, p_secret_hash)
  on conflict (id) do update set secret_hash = excluded.secret_hash, updated_at = now()
  where public.agent_gateway.secret_hash <> excluded.secret_hash;
$$;

create or replace function public.agent_gateway_accepts(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agent_gateway
    where secret_hash = encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex')
  );
$$;

create or replace function public.restrict_agent_tokens()
returns void
language plpgsql
set search_path = ''
as $$
declare
  claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
  if claims is not null and coalesce(claims::jsonb ->> 'client_id', '') <> '' then
    perform set_config('transaction_read_only', 'on', true);
    if not public.agent_gateway_accepts(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-agent-gateway'
    ) then
      raise exception 'Agents may only connect through the MCP server' using errcode = '42501';
    end if;
  end if;
end;
$$;

-- Realtime does not go through PostgREST, so the published tables that hold
-- money, staff, recipes or customers check the same thing in RLS. Always true for
-- app sessions. Called directly, never in a subquery, on profiles (see 299).
create or replace function public.agent_request_allowed()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
  if claims is null or coalesce(claims::jsonb ->> 'client_id', '') = '' then
    return true;
  end if;
  return public.agent_gateway_accepts(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-agent-gateway'
  );
end;
$$;
revoke all on function public.agent_request_allowed() from public;
grant execute on function public.agent_request_allowed() to anon, authenticated, service_role;

drop policy if exists agents_only_through_gateway on public.expenses;
create policy agents_only_through_gateway on public.expenses as restrictive
  for select to authenticated using ((select public.agent_request_allowed()));
drop policy if exists agents_only_through_gateway on public.orders;
create policy agents_only_through_gateway on public.orders as restrictive
  for select to authenticated using ((select public.agent_request_allowed()));
drop policy if exists agents_only_through_gateway on public.order_items;
create policy agents_only_through_gateway on public.order_items as restrictive
  for select to authenticated using ((select public.agent_request_allowed()));
drop policy if exists agents_only_through_gateway on public.loyalty_cards;
create policy agents_only_through_gateway on public.loyalty_cards as restrictive
  for select to authenticated using ((select public.agent_request_allowed()));
drop policy if exists agents_only_through_gateway on public.loyalty_transactions;
create policy agents_only_through_gateway on public.loyalty_transactions as restrictive
  for select to authenticated using ((select public.agent_request_allowed()));
drop policy if exists agents_only_through_gateway on public.profiles;
create policy agents_only_through_gateway on public.profiles as restrictive
  for select to authenticated using (public.agent_request_allowed());

-- What the MCP server asks before it serves anything. Volatile on purpose:
-- PostgREST runs stable functions read-only anyway, which would hide a missing guard.
create or replace function public.agent_token_is_read_only()
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
begin
  return current_setting('transaction_read_only') = 'on';
end;
$$;

revoke all on function public.register_agent_gateway(text) from public, anon, authenticated;
grant execute on function public.register_agent_gateway(text) to service_role;
revoke all on function public.agent_gateway_accepts(text) from public;
grant execute on function public.agent_gateway_accepts(text) to anon, authenticated, service_role;
revoke all on function public.restrict_agent_tokens() from public;
grant execute on function public.restrict_agent_tokens() to anon, authenticated, service_role;
revoke all on function public.agent_token_is_read_only() from public, anon;
grant execute on function public.agent_token_is_read_only() to authenticated;

do $$
declare
  existing text;
begin
  select split_part(setting, '=', 2) into existing
  from pg_catalog.pg_db_role_setting role_setting
  join pg_catalog.pg_roles role on role.oid = role_setting.setrole
  cross join lateral unnest(role_setting.setconfig) as setting
  where role.rolname = 'authenticator' and setting like 'pgrst.db_pre_request=%'
  limit 1;
  if coalesce(existing, '') not in ('', 'public.restrict_agent_tokens') then
    raise exception 'authenticator already runs % before each request; combine it with 319 first', existing;
  end if;
end;
$$;

alter role authenticator set pgrst.db_pre_request = 'public.restrict_agent_tokens';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

commit;
