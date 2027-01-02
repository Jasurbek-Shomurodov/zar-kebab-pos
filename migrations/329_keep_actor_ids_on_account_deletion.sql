-- Deleting a Team account failed in two ways:
-- 1. employee_kpi_rules.order_opener_profile_id was ON DELETE RESTRICT (196), so
--    any account once chosen as a KPI order opener could never be deleted.
-- 2. ON DELETE SET NULL rewrites the referencing row, and these tables rightly
--    reject edits of used KPI rules, old salary rates, Bazaar expenses and
--    salary-paid payments.
-- These columns are historical actor IDs, like accounting_record_audit.changed_by
-- (204). Drop the live-account FK and keep every row and every guard unchanged.
begin;
set local lock_timeout = '5s';

alter table public.employee_kpi_rules
  drop constraint if exists employee_kpi_rules_order_opener_profile_id_fkey,
  drop constraint if exists employee_kpi_rules_created_by_fkey;
alter table public.employee_salary_rates
  drop constraint if exists employee_salary_rates_created_by_fkey;
alter table public.employee_salary_payments
  drop constraint if exists employee_salary_payments_created_by_fkey;
alter table public.expenses
  drop constraint if exists expenses_created_by_fkey;
alter table public.order_payments
  drop constraint if exists order_payments_created_by_fkey;

comment on column public.employee_kpi_rules.order_opener_profile_id is
  'POS account whose orders count for this rule. Intentionally not a foreign key: the ID stays after account deletion.';
comment on column public.employee_kpi_rules.created_by is
  'Historical actor UUID. Intentionally not a foreign key: account deletion must not rewrite the row.';
comment on column public.employee_salary_rates.created_by is
  'Historical actor UUID. Intentionally not a foreign key: account deletion must not rewrite the row.';
comment on column public.employee_salary_payments.created_by is
  'Historical actor UUID. Intentionally not a foreign key: account deletion must not rewrite the row.';
comment on column public.expenses.created_by is
  'Historical actor UUID. Intentionally not a foreign key: account deletion must not rewrite the row.';
comment on column public.order_payments.created_by is
  'Historical actor UUID. Intentionally not a foreign key: account deletion must not rewrite the row.';

commit;
