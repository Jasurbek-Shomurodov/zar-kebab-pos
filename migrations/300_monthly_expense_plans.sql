-- Monthly expense plans for Financial analysis (plan and actual).
--
-- Salary is planned by payroll and rent and utilities by Settings
-- (business_settings.monthly_rent_uzs / monthly_utilities_uzs). Every other
-- spending category had no plan, so the owner could not see how much of a
-- month's budget was used. A plan row is the amount for one category from its
-- month onward: it stays in force until a later month has its own row, and an
-- amount of 0 ends the plan. Only the current month or a later one can be
-- set, so the plan a finished month was measured against never changes.
-- Plans are targets only: nothing is written to expenses or Accounting.
-- Apply before deploying the Financial analysis UI that reads these; without
-- it the page shows the payroll and Settings plans and hides plan editing.

begin;
set local lock_timeout = '5s';

create table if not exists public.monthly_expense_plans (
  month_start date not null check (month_start = date_trunc('month', month_start)::date),
  category text not null check (category in (
    'products_bazaar', 'charcoal', 'equipment', 'tax', 'delivery',
    'marketing', 'repair', 'investment', 'salary_one_time', 'other'
  )),
  planned_amount bigint not null check (planned_amount >= 0 and planned_amount <= 100000000000),
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  primary key (month_start, category)
);

alter table public.monthly_expense_plans enable row level security;

drop policy if exists "feature_access_read_monthly_expense_plans" on public.monthly_expense_plans;
create policy "feature_access_read_monthly_expense_plans"
  on public.monthly_expense_plans for select
  to authenticated
  using (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis'));

-- Writes only through set_monthly_expense_plan.
revoke all on public.monthly_expense_plans from public, anon, authenticated;
grant select on public.monthly_expense_plans to authenticated;

-- The plan in force for one month: per category, the newest row at or before it.
create or replace function public.get_monthly_expense_plans(p_month_start date)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  month_first date := date_trunc('month', p_month_start)::date;
begin
  if not (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis')) then
    raise exception 'Financial analysis access is required' using errcode = '42501';
  end if;
  if p_month_start is null then
    raise exception 'A month is required' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'month_start', month_first,
    'can_edit', month_first >= date_trunc('month', timezone('Asia/Tashkent', now()))::date,
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category', latest.category,
        'planned_amount', latest.planned_amount,
        'since', latest.month_start
      ) order by latest.category)
      from (
        select distinct on (p.category) p.category, p.planned_amount, p.month_start
        from public.monthly_expense_plans p
        where p.month_start <= month_first
        order by p.category, p.month_start desc
      ) latest
      where latest.planned_amount > 0
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_monthly_expense_plans(date) from public, anon, authenticated;
grant execute on function public.get_monthly_expense_plans(date) to authenticated;

create or replace function public.set_monthly_expense_plan(
  p_month_start date,
  p_category text,
  p_planned_amount bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  month_first date := date_trunc('month', p_month_start)::date;
  this_month date := date_trunc('month', timezone('Asia/Tashkent', now()))::date;
begin
  if not (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis')) then
    raise exception 'Financial analysis access is required' using errcode = '42501';
  end if;
  if p_month_start is null then
    raise exception 'A month is required' using errcode = '22023';
  end if;
  if month_first < this_month then
    raise exception 'The plan of a finished month cannot be changed' using errcode = '22023';
  end if;
  if month_first > (this_month + interval '12 months')::date then
    raise exception 'A plan can be set at most 12 months ahead' using errcode = '22023';
  end if;
  if p_category is null or p_category not in (
    'products_bazaar', 'charcoal', 'equipment', 'tax', 'delivery',
    'marketing', 'repair', 'investment', 'salary_one_time', 'other'
  ) then
    raise exception 'This category cannot have a monthly plan' using errcode = '22023';
  end if;
  if p_planned_amount is null or p_planned_amount < 0 or p_planned_amount > 100000000000 then
    raise exception 'A planned amount must be between 0 and 100 000 000 000' using errcode = '22023';
  end if;

  -- Same month and category: the last value wins, so a retried save is harmless.
  insert into public.monthly_expense_plans (month_start, category, planned_amount, changed_by, changed_at)
  values (month_first, p_category, p_planned_amount, auth.uid(), now())
  on conflict (month_start, category) do update
    set planned_amount = excluded.planned_amount,
        changed_by = excluded.changed_by,
        changed_at = excluded.changed_at;

  return public.get_monthly_expense_plans(month_first);
end;
$$;

revoke all on function public.set_monthly_expense_plan(date, text, bigint) from public, anon, authenticated;
grant execute on function public.set_monthly_expense_plan(date, text, bigint) to authenticated;

notify pgrst, 'reload schema';

commit;
