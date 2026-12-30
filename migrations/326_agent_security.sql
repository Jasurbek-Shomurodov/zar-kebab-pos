-- Limits and control over outside AI agents (319, 325).
--
-- 1. An agent may add at most 10 bazaar purchases and 30 000 000 UZS per account in
--    24 hours. Larger ones are entered in the POS. Kept here, not in the server, so
--    several server instances cannot each allow the full amount.
-- 2. Owners see every connected agent and can disconnect one (Settings).
-- 3. Signed-in accounts can no longer write to the old menu-images bucket: photos have
--    lived in R2 since June 2026 and nothing uploads there, but any account, a customer's
--    or an agent's included, still could. Reading the old files is unchanged.
-- Works with the code that is live before it. Requires 325.
begin;
set local lock_timeout = '5s';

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
  recent_count integer;
  recent_total bigint;
begin
  if agent_client = '' then
    raise exception 'Only a connected agent may use this function' using errcode = '42501';
  end if;
  if payload ? 'id' then
    raise exception 'An agent may only add a new purchase' using errcode = '42501';
  end if;
  -- One at a time per account, so parallel calls cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('agent-bazaar:' || auth.uid()::text, 0));

  saved := public.save_bazaar_purchase(payload);

  if not coalesce((saved ->> 'idempotent_replay')::boolean, false) then
    select left(regexp_replace(btrim(client.client_name), '\s+', ' ', 'g'), 40)
    into agent_name
    from auth.oauth_clients as client
    where client.id::text = agent_client;

    update public.bazaar_purchases
    set added_via = coalesce(nullif(agent_name, ''), 'AI')
    where id = (saved ->> 'id')::uuid;

    select count(*), coalesce(sum(purchase.total_amount), 0)
    into recent_count, recent_total
    from public.bazaar_purchases as purchase
    where purchase.created_by = auth.uid()
      and purchase.added_via <> ''
      and purchase.created_at > now() - interval '24 hours';
    if recent_count > 10 or recent_total > 30000000 then
      raise exception 'Agents may add at most 10 purchases and 30 000 000 UZS in 24 hours. Enter this one in the POS.';
    end if;
  end if;
  return saved;
end;
$$;
revoke all on function public.agent_save_bazaar_purchase(jsonb) from public, anon;
grant execute on function public.agent_save_bazaar_purchase(jsonb) to authenticated;

create or replace function public.require_owner_for_agent_connections()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', '') <> ''
    or not exists (
      select 1 from public.profiles as profile
      where profile.id = auth.uid() and profile.status::text = 'active' and profile.role::text = 'owner'
    ) then
    raise exception 'Only an owner can manage connected agents' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.require_owner_for_agent_connections() from public, anon, authenticated;

create or replace function public.list_agent_connections()
returns table (user_id uuid, account_name text, client_id uuid, agent_name text, connected_at timestamptz, last_used_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_owner_for_agent_connections();
  return query
    select session.user_id,
      coalesce(nullif(btrim(profile.full_name), ''), nullif(btrim(profile.email), ''), ''),
      client.id,
      left(client.client_name, 80),
      min(session.created_at),
      max(greatest(session.created_at, session.refreshed_at at time zone 'UTC'))
    from auth.sessions as session
    join auth.oauth_clients as client on client.id = session.oauth_client_id
    left join public.profiles as profile on profile.id = session.user_id
    where session.not_after is null or session.not_after > now()
    group by session.user_id, profile.full_name, profile.email, client.id, client.client_name
    order by 6 desc;
end;
$$;

-- Ends the agent's sessions at once and withdraws the approval, so connecting again asks again.
create or replace function public.disconnect_agent(p_user_id uuid, p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_owner_for_agent_connections();
  if p_user_id is null or p_client_id is null then
    raise exception 'The account and the agent are required';
  end if;
  update auth.oauth_consents set revoked_at = now()
  where oauth_consents.user_id = p_user_id and oauth_consents.client_id = p_client_id and revoked_at is null;
  delete from auth.sessions
  where sessions.user_id = p_user_id and sessions.oauth_client_id = p_client_id;
end;
$$;

revoke all on function public.list_agent_connections() from public, anon;
revoke all on function public.disconnect_agent(uuid, uuid) from public, anon;
grant execute on function public.list_agent_connections() to authenticated;
grant execute on function public.disconnect_agent(uuid, uuid) to authenticated;

drop policy if exists "Authenticated users can update menu images" on storage.objects;
drop policy if exists "Authenticated users can upload menu images" on storage.objects;

notify pgrst, 'reload schema';
commit;
