-- Outside AI agents (319) may add Daily Bazaar purchases, and nothing else.
--
-- An agent request stays read-only unless it is a POST to exactly one function,
-- agent_save_bazaar_purchase, and still only through the MCP server. That function
-- can add a purchase but never edit one; save_bazaar_purchase inside it checks the
-- account's Bazaar permission, the ingredients, the date and closed months as usual.
-- added_via keeps the agent's name, so the history and the Telegram image say how
-- the purchase was entered. Apply before the server and page that read added_via.
-- Requires 319.
begin;
set local lock_timeout = '5s';

alter table public.bazaar_purchases
  add column if not exists added_via text not null default '';
comment on column public.bazaar_purchases.added_via is
  'Name of the AI agent that entered the purchase; empty when a person did it in the POS.';

create or replace function public.restrict_agent_tokens()
returns void
language plpgsql
set search_path = ''
as $$
declare
  claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
  if claims is not null and coalesce(claims::jsonb ->> 'client_id', '') <> '' then
    if coalesce(current_setting('request.method', true), '') <> 'POST'
      or coalesce(current_setting('request.path', true), '') !~ '^/?(rest/v1/)?rpc/agent_save_bazaar_purchase$' then
      perform set_config('transaction_read_only', 'on', true);
    end if;
    if not public.agent_gateway_accepts(
      nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-agent-gateway'
    ) then
      raise exception 'Agents may only connect through the MCP server' using errcode = '42501';
    end if;
  end if;
end;
$$;

create or replace function public.agent_save_bazaar_purchase(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  agent_client text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', '');
  agent_name text;
  saved jsonb;
begin
  if agent_client = '' then
    raise exception 'Only a connected agent may use this function' using errcode = '42501';
  end if;
  if payload ? 'id' then
    raise exception 'An agent may only add a new purchase' using errcode = '42501';
  end if;

  saved := public.save_bazaar_purchase(payload);

  if not coalesce((saved ->> 'idempotent_replay')::boolean, false) then
    select left(regexp_replace(btrim(client.client_name), '\s+', ' ', 'g'), 40)
    into agent_name
    from auth.oauth_clients as client
    where client.id::text = agent_client;

    update public.bazaar_purchases
    set added_via = coalesce(nullif(agent_name, ''), 'AI')
    where id = (saved ->> 'id')::uuid;
  end if;
  return saved;
end;
$$;

revoke all on function public.agent_save_bazaar_purchase(jsonb) from public, anon;
grant execute on function public.agent_save_bazaar_purchase(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
