-- Salary payments are either salary or an advance (Avans).
--
-- Until now one kind of payment did both jobs: it paid what the employee was
-- owed and, when it was larger than that, silently became an advance. The
-- owner's rule (14 Dec 2026): a salary payment can never be more than the
-- employee's balance, and money paid ahead is recorded on purpose as an
-- advance. payment_kind says which one a row is. Existing rows, and the
-- non-cash payments created by orders paid from salary, stay 'salary'.
-- The ledger is unchanged: both kinds are subtracted from the salary balance
-- in the same way, so an advance still carries forward against later salary.
-- The balance cap is applied by the Salaries screen from the shared payroll
-- ledger (getSalaryPaymentLimit); the database only records the kind.
-- Apply before deploying the Salaries UI that writes payment_kind.

begin;

alter table public.employee_salary_payments
  add column if not exists payment_kind text not null default 'salary';

alter table public.employee_salary_payments
  drop constraint if exists employee_salary_payments_payment_kind_check;

alter table public.employee_salary_payments
  add constraint employee_salary_payments_payment_kind_check
  check (payment_kind in ('salary', 'advance'));

-- An order paid from salary is a deduction, never an advance on purpose.
alter table public.employee_salary_payments
  drop constraint if exists employee_salary_payments_order_kind_check;

alter table public.employee_salary_payments
  add constraint employee_salary_payments_order_kind_check
  check (payment_method <> 'salary' or payment_kind = 'salary');

notify pgrst, 'reload schema';

commit;
