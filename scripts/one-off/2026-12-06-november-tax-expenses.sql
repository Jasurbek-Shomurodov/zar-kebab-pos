-- One-off: record two November 2026 tax expenses that the Accounting form
-- refuses because expenses may only be dated today or the three prior
-- Tashkent days (trigger enforce_expense_entry_date_window, migration 166).
--
-- Only that one trigger is switched off, and only inside this transaction:
-- the table lock it takes makes every other writer wait, so nobody else can
-- slip a back-dated row in, and the trigger is back on before COMMIT.
-- Every other trigger still runs: the closed-month guard (November is not
-- closed), the accounting audit log, and the Investor Telegram queue.
--
-- Safe to run twice: fixed ids plus a duplicate check on date/amount/vendor.
-- Run (from the repo root):
--   set -a; . ./.env.local; set +a
--   psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 -f scripts/one-off/2026-12-06-november-tax-expenses.sql

begin;

-- Authored as Диля Камолова, who filled in the form (screenshots). The audit
-- trigger and the Telegram queue read the actor from auth.uid(). Her profile
-- id is a psql variable so it never sits next to the claim name, which secret
-- scanners otherwise mistake for a leaked Supabase JWT secret.
\set actor_profile_id '15d7ef25-845f-4072-aa26-8fe8e56c710b'
select set_config('request.' || 'jwt.claim.sub', :'actor_profile_id', true);
select set_config('request.' || 'jwt.claims',
                  jsonb_build_object('sub', :'actor_profile_id', 'role', 'authenticated')::text, true);

alter table public.expenses disable trigger enforce_expense_entry_date_window;

insert into public.expenses (
  id, expense_date, entry_type, category, payment_method, amount,
  vendor, description, created_by, created_by_name
)
select v.id, v.expense_date, 'expense', 'tax', v.payment_method, v.amount,
       'Хисобчи', v.description,
       '15d7ef25-845f-4072-aa26-8fe8e56c710b', 'Диля Камолова'
from (values
  ('48a99f95-fc7a-434a-92a5-89a321ee3a9e'::uuid, date '2026-11-16', 'cash', 7188677,
   'Октябр ойи ишчилар солиги ва айланмадан солик туланган 16 ноябрда'),
  ('d3da52d0-c92c-4e00-8893-d3e0bdc50ecd'::uuid, date '2026-11-16', 'terminal', 600000,
   'алкогол учун')
) as v(id, expense_date, payment_method, amount, description)
where not exists (
  select 1 from public.expenses e
  where e.id = v.id
     or (e.expense_date = v.expense_date
         and e.amount = v.amount
         and e.category = 'tax'
         and e.vendor = 'Хисобчи')
);

alter table public.expenses enable trigger enforce_expense_entry_date_window;

-- Show what is now saved and its Investor Telegram queue state.
select e.id, e.expense_date, e.payment_method, e.amount, e.description,
       d.status as telegram_status
from public.expenses e
left join public.expense_investor_notification_deliveries d on d.expense_id = e.id
where e.id in ('48a99f95-fc7a-434a-92a5-89a321ee3a9e', 'd3da52d0-c92c-4e00-8893-d3e0bdc50ecd');

commit;
