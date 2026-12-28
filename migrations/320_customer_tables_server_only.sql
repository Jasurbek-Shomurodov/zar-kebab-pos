-- The customers and telegram_users tables are used by our server only: the
-- Telegram bot, the Mini App sign-in and order messages, all with the service
-- key. 017 let every signed-in account read and change them, and anyone can
-- register as a guest. App accounts now have no access; the service role keeps its own.
begin;
set local lock_timeout = '5s';

drop policy if exists staff_all_customers on public.customers;
drop policy if exists staff_all_telegram_users on public.telegram_users;

alter table public.customers enable row level security;
alter table public.telegram_users enable row level security;

revoke all on table public.customers, public.telegram_users from public, anon, authenticated;
grant select, insert, update, delete on table public.customers, public.telegram_users to service_role;

notify pgrst, 'reload schema';

commit;
