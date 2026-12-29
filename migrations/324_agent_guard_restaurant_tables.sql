-- Reservations hold guests' phone numbers, and restaurant_tables is published to
-- Realtime, which skips PostgREST and with it 319's pre-request check. Any staff
-- account can connect an agent now, so an agent token must not read the table
-- around the MCP server. App sessions are unaffected. Requires 319.
begin;
set local lock_timeout = '5s';

drop policy if exists agents_only_through_gateway on public.restaurant_tables;
create policy agents_only_through_gateway on public.restaurant_tables as restrictive
  for select to authenticated using ((select public.agent_request_allowed()));

commit;
