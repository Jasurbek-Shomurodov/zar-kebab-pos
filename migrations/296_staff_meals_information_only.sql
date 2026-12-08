-- Staff meals become information only in the money-based figures.
--
-- Staff eat food bought through Daily Bazaar, and every Bazaar purchase is a
-- recorded expense. The calculated meal total (rate x employees present,
-- employee_daily_meal_expenses) was subtracted on top of that in owner profit,
-- the all-time remainder, monthly cash flow and the monthly spending
-- breakdown, so the same food was counted twice.
--
-- From here on those figures no longer subtract meals. The daily meal
-- snapshots stay, and stay frozen with a closed month: the recipe-based daily
-- summary and break-even target still use them, because sold-dish recipe cost
-- does not include what the staff ate.
--
-- Closed months are not rewritten. Their closes keep the profit they froze,
-- marked meals_deducted. The meals they subtracted come back once, as
-- meal_correction on the first month after the last such close, so the
-- all-time remainder still returns to zero when that month is closed.
-- Reopening a marked close moves the correction with it.
--
-- Apply before the UI and the Telegram sender that read the new keys; both
-- keep the old formula until get_accounting_owner_profit reports meal_basis.

begin;
set local lock_timeout = '5s';

-- Existing closes subtracted meals (default true fills them without touching
-- the immutable rows); every later close does not.
alter table public.accounting_month_closes
  add column if not exists meals_deducted boolean not null default true,
  add column if not exists meal_correction bigint not null default 0;
alter table public.accounting_month_closes
  alter column meals_deducted set default false;

-- Meals subtracted by closes made before this migration, given back to the
-- month right after the last of them. Zero for every other month.
create or replace function public.accounting_meal_correction(p_month_start date)
returns bigint
language sql
security definer
stable
set search_path = public
as $$
  select case
    when p_month_start = (
      select (max(c.month_start) + interval '1 month')::date
      from public.accounting_month_closes c
      where c.meals_deducted
    ) then coalesce((
      select sum(c.employee_meals) from public.accounting_month_closes c where c.meals_deducted
    ), 0)
    else 0
  end::bigint;
$$;

revoke all on function public.accounting_meal_correction(date) from public, anon, authenticated;

create or replace function public.accounting_month_close_json(c public.accounting_month_closes)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', c.id,
    'month_start', c.month_start,
    'cafe_income', c.cafe_income,
    'other_income', c.other_income,
    'investor_support', c.investor_support,
    'recorded_expenses', c.recorded_expenses,
    'legacy_paid_bonuses', c.legacy_paid_bonuses,
    'employee_meals', c.employee_meals,
    'meals_deducted', c.meals_deducted,
    'meal_correction', c.meal_correction,
    'salary_earned', c.salary_earned,
    'salary_breakdown', c.salary_breakdown,
    'owner_profit', c.owner_profit,
    'settled_amount', c.settled_amount,
    'request_id', c.request_id,
    'closed_by_name', c.closed_by_name,
    'closed_at', c.closed_at
  );
$$;

revoke all on function public.accounting_month_close_json(public.accounting_month_closes) from public, anon, authenticated;

create or replace function public.get_accounting_owner_profit()
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_today date := timezone('Asia/Tashkent', now())::date;
  v_current_month date := date_trunc('month', timezone('Asia/Tashkent', now()))::date;
  v_first_month date := public.accounting_first_active_month();
  v_last_closed date;
  v_open_from date;
begin
  if not public.current_staff_can_access_any(array['financial_analysis', 'expenses']) then
    raise exception 'Accounting access is required' using errcode = '42501';
  end if;

  select max(c.month_start) into v_last_closed from public.accounting_month_closes c;
  v_open_from := coalesce((v_last_closed + interval '1 month')::date, v_first_month, v_current_month);

  return jsonb_build_object(
    'today', v_today,
    'meal_basis', 'information',
    'first_active_month', v_first_month,
    'closes', coalesce((
      select jsonb_agg(public.accounting_month_close_json(c) order by c.month_start)
      from public.accounting_month_closes c
    ), '[]'::jsonb),
    'open_months', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month_start', m.month_start,
        'cafe_income', m.cafe_income,
        'other_income', m.other_income,
        'investor_support', m.investor_support,
        'recorded_expenses', m.recorded_expenses,
        'legacy_paid_bonuses', m.legacy_paid_bonuses,
        'employee_meals', m.employee_meals,
        'meal_correction', public.accounting_meal_correction(m.month_start)
      ) order by m.month_start)
      from public.accounting_month_components(v_open_from, v_current_month) m
      where v_open_from <= v_current_month
    ), '[]'::jsonb),
    'expense_categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month_start', grouped.month_start,
        'category', grouped.category,
        'amount', grouped.amount
      ) order by grouped.month_start, grouped.amount desc)
      from (
        select
          date_trunc('month', e.expense_date)::date as month_start,
          coalesce(e.category, 'other') as category,
          sum(greatest(0, round(coalesce(e.amount, 0)::numeric)))::bigint as amount
        from public.expenses e
        where e.entry_type <> 'income'
          and e.expense_date >= coalesce(v_first_month, v_current_month)
        group by 1, 2
      ) grouped
      where grouped.amount > 0
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_accounting_owner_profit() from public, anon, authenticated;
grant execute on function public.get_accounting_owner_profit() to authenticated;

create or replace function public.close_accounting_month(
  p_month_start date,
  p_salary_earned bigint,
  p_salary_breakdown jsonb,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
volatile
set search_path = public
as $$
declare
  v_today date := timezone('Asia/Tashkent', now())::date;
  v_first_month date;
  v_existing public.accounting_month_closes;
  v_saved public.accounting_month_closes;
  v_components record;
  v_breakdown_total numeric;
  v_owner_profit bigint;
  v_meal_correction bigint;
  v_name text;
begin
  if not public.is_owner() then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  if p_request_id is null or p_month_start is null or p_salary_earned is null then
    raise exception 'invalid_month_close' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('accounting_month_close'));

  select * into v_existing from public.accounting_month_closes where request_id = p_request_id;
  if found then
    return public.accounting_month_close_json(v_existing);
  end if;

  if p_month_start <> date_trunc('month', p_month_start)::date then
    raise exception 'invalid_month_close' using errcode = '22023';
  end if;
  if exists (select 1 from public.accounting_month_closes where month_start = p_month_start) then
    raise exception 'month_already_closed' using errcode = 'P0001';
  end if;
  if v_today < ((p_month_start + interval '1 month')::date + 3) then
    raise exception 'month_not_finished' using errcode = 'P0001';
  end if;

  v_first_month := public.accounting_first_active_month();
  if v_first_month is null or p_month_start < v_first_month then
    raise exception 'month_has_no_activity' using errcode = 'P0001';
  end if;
  if p_month_start <> coalesce(
    (select (max(month_start) + interval '1 month')::date from public.accounting_month_closes),
    v_first_month
  ) then
    raise exception 'earlier_month_open' using errcode = 'P0001';
  end if;

  if jsonb_typeof(coalesce(p_salary_breakdown, 'null'::jsonb)) <> 'array' then
    raise exception 'salary_breakdown_mismatch' using errcode = '22023';
  end if;
  select coalesce(sum(round(coalesce((item ->> 'earned')::numeric, 0))), 0)
  into v_breakdown_total
  from jsonb_array_elements(p_salary_breakdown) item;
  if v_breakdown_total <> p_salary_earned then
    raise exception 'salary_breakdown_mismatch' using errcode = '22023';
  end if;

  -- Every KPI shift and employee-meal day must be finalized first, so nothing
  -- the daily cron writes later can land in a closed month. Without KPI rules
  -- or employees there is nothing to wait for ('infinity' empties the range).
  if exists (
    select 1
    from generate_series(
      greatest(p_month_start, coalesce((select min(rule.effective_from) from public.employee_kpi_rules rule), 'infinity'::date)),
      (p_month_start + interval '1 month' - interval '1 day')::date,
      interval '1 day'
    ) day
    where not exists (select 1 from public.employee_daily_kpi_runs run where run.business_date = day::date)
  ) then
    raise exception 'kpi_days_pending' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from generate_series(
      greatest(p_month_start, coalesce((select min(profile.joined_at) from public.employee_salary_profiles profile), 'infinity'::date)),
      (p_month_start + interval '1 month' - interval '1 day')::date,
      interval '1 day'
    ) day
    where not exists (select 1 from public.employee_daily_meal_expenses meal where meal.business_date = day::date)
  ) then
    raise exception 'meal_days_pending' using errcode = 'P0001';
  end if;

  select * into v_components from public.accounting_month_components(p_month_start, p_month_start);

  -- Staff food is bought through Daily Bazaar, so it is already inside
  -- recorded_expenses. The calculated meal total is stored for information
  -- only. Months closed before 296 subtracted it; the oldest open month takes
  -- that amount back once.
  v_meal_correction := public.accounting_meal_correction(p_month_start);
  v_owner_profit := v_components.cafe_income + v_components.other_income
    - v_components.recorded_expenses - v_components.legacy_paid_bonuses
    - p_salary_earned + v_meal_correction;

  select coalesce(nullif(trim(p.full_name), ''), p.email) into v_name
  from public.profiles p where p.id = auth.uid();

  insert into public.accounting_month_closes (
    month_start, cafe_income, other_income, investor_support, recorded_expenses,
    legacy_paid_bonuses, employee_meals, salary_earned, salary_breakdown,
    owner_profit, settled_amount, request_id, closed_by, closed_by_name,
    meals_deducted, meal_correction
  ) values (
    p_month_start, v_components.cafe_income, v_components.other_income, v_components.investor_support,
    v_components.recorded_expenses, v_components.legacy_paid_bonuses, v_components.employee_meals,
    p_salary_earned, p_salary_breakdown, v_owner_profit,
    v_owner_profit + v_components.investor_support, p_request_id, auth.uid(), v_name,
    false, v_meal_correction
  )
  returning * into v_saved;

  return public.accounting_month_close_json(v_saved);
end;
$$;

revoke all on function public.close_accounting_month(date, bigint, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.close_accounting_month(date, bigint, jsonb, uuid) to authenticated;

-- 257's remainder without the calculated meals: they never left the till.
-- employee_meals stays in the result for information.
create or replace function public.get_accounting_all_time_balance()
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  cafe_income numeric := 0;
  recorded_income numeric := 0;
  recorded_expenses numeric := 0;
  salary_payments numeric := 0;
  legacy_paid_bonuses numeric := 0;
  employee_meals numeric := 0;
  owner_settled numeric := 0;
begin
  if not public.current_staff_can_access('expenses') then
    raise exception 'Accounting access is required' using errcode = '42501';
  end if;

  select coalesce(sum(greatest(0, round(coalesce(o.total, 0)::numeric))), 0)
  into cafe_income
  from public.orders o
  where o.status::text is distinct from 'cancelled'
    and o.payment_status::text is distinct from 'cancelled'
    and (
      o.paid_at is not null
      or (
        o.paid_at is null
        and (o.payment_status::text = 'paid' or o.status::text in ('paid', 'completed'))
      )
    );

  select
    coalesce(sum(greatest(0, round(coalesce(e.amount, 0)::numeric))) filter (where e.entry_type = 'income'), 0),
    coalesce(sum(greatest(0, round(coalesce(e.amount, 0)::numeric))) filter (where e.entry_type <> 'income'), 0)
  into recorded_income, recorded_expenses
  from public.expenses e;

  select coalesce(sum(greatest(0, round(coalesce(p.amount, 0)::numeric))), 0)
  into salary_payments
  from public.employee_salary_payments p;

  select coalesce(sum(greatest(0, round(coalesce(b.amount, 0)::numeric))), 0)
  into legacy_paid_bonuses
  from public.employee_salary_bonuses b
  where b.accrues_to_salary is not true;

  select coalesce(sum(greatest(0, round(coalesce(m.total_amount, 0)::numeric))), 0)
  into employee_meals
  from public.employee_daily_meal_expenses m;

  select coalesce(sum(c.settled_amount), 0)
  into owner_settled
  from public.accounting_month_closes c;

  return jsonb_build_object(
    'balance', cafe_income + recorded_income - recorded_expenses - salary_payments - legacy_paid_bonuses - owner_settled,
    'cafe_income', cafe_income,
    'recorded_income', recorded_income,
    'recorded_expenses', recorded_expenses,
    'salary_payments', salary_payments,
    'legacy_paid_bonuses', legacy_paid_bonuses,
    'employee_meals', employee_meals,
    'owner_settled', owner_settled
  );
end;
$$;

revoke all on function public.get_accounting_all_time_balance()
  from public, anon, authenticated;
grant execute on function public.get_accounting_all_time_balance()
  to authenticated;

-- 230's monthly cash flow: spent is recorded expenses, salary payments and
-- legacy paid bonuses only.
create or replace function public.get_accounting_monthly_cashflow(
  p_month_count integer default 12
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_month_count integer := greatest(1, least(coalesce(p_month_count, 12), 36));
  v_current_month date := date_trunc('month', timezone('Asia/Tashkent', now()))::date;
  v_first_month date;
  v_months jsonb;
  v_totals jsonb;
begin
  if not (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis')) then
    raise exception 'Financial analysis access is required' using errcode = '42501';
  end if;

  v_first_month := (v_current_month - ((v_month_count - 1) * interval '1 month'))::date;

  with paid_orders as materialized (
    select
      o.id,
      greatest(0, round(coalesce(o.total, 0)::numeric)) as cafe_income,
      date_trunc('month', timezone('Asia/Tashkent', coalesce(o.paid_at, o.created_at)))::date as month_start
    from public.orders o
    where o.status::text is distinct from 'cancelled'
      and o.payment_status::text is distinct from 'cancelled'
      and (
        o.paid_at is not null
        or (o.payment_status::text = 'paid' or o.status::text in ('paid', 'completed'))
      )
  ),
  order_months as (
    select month_start, sum(cafe_income) as cafe_income, count(*) as order_count
    from paid_orders
    group by month_start
  ),
  cost_months as (
    select
      paid_orders.month_start,
      round(sum(
        greatest(0, coalesce(item.quantity, 1)::numeric)
        * greatest(0, coalesce(item.cost_price, 0)::numeric)
      )) as sales_cost
    from public.order_items item
    join paid_orders on paid_orders.id = item.order_id
    where paid_orders.month_start >= v_first_month
      and lower(coalesce(item.status::text, '')) <> 'cancelled'
    group by paid_orders.month_start
  ),
  expense_months as (
    select
      date_trunc('month', e.expense_date)::date as month_start,
      sum(greatest(0, round(coalesce(e.amount, 0)::numeric))) filter (where e.entry_type = 'income' and e.category = 'investor_support') as investor_support,
      sum(greatest(0, round(coalesce(e.amount, 0)::numeric))) filter (where e.entry_type = 'income' and e.category is distinct from 'investor_support') as other_income,
      sum(greatest(0, round(coalesce(e.amount, 0)::numeric))) filter (where e.entry_type <> 'income') as recorded_expenses
    from public.expenses e
    where e.expense_date is not null
    group by 1
  ),
  salary_months as (
    select date_trunc('month', p.paid_date)::date as month_start, sum(greatest(0, round(coalesce(p.amount, 0)::numeric))) as salary_payments
    from public.employee_salary_payments p
    where p.paid_date is not null
    group by 1
  ),
  bonus_months as (
    select date_trunc('month', b.bonus_date)::date as month_start, sum(greatest(0, round(coalesce(b.amount, 0)::numeric))) as legacy_paid_bonuses
    from public.employee_salary_bonuses b
    where b.accrues_to_salary is not true and b.bonus_date is not null
    group by 1
  ),
  all_months as (
    select month_start from order_months
    union select month_start from expense_months
    union select month_start from salary_months
    union select month_start from bonus_months
  ),
  monthly as (
    select
      a.month_start,
      coalesce(o.cafe_income, 0) as cafe_income,
      coalesce(o.order_count, 0) as order_count,
      coalesce(c.sales_cost, 0) as sales_cost,
      coalesce(e.investor_support, 0) as investor_support,
      coalesce(e.other_income, 0) as other_income,
      coalesce(e.recorded_expenses, 0) + coalesce(s.salary_payments, 0) + coalesce(b.legacy_paid_bonuses, 0) as spent,
      coalesce(s.salary_payments, 0) + coalesce(b.legacy_paid_bonuses, 0) as salaries
    from all_months a
    left join order_months o on o.month_start = a.month_start
    left join cost_months c on c.month_start = a.month_start
    left join expense_months e on e.month_start = a.month_start
    left join salary_months s on s.month_start = a.month_start
    left join bonus_months b on b.month_start = a.month_start
  ),
  requested as (
    select month_value::date as month_start
    from generate_series(v_first_month, v_current_month, interval '1 month') month_value
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'month_start', r.month_start,
        'cafe_income', coalesce(mo.cafe_income, 0),
        'order_count', coalesce(mo.order_count, 0),
        'sales_cost', coalesce(mo.sales_cost, 0),
        'investor_support', coalesce(mo.investor_support, 0),
        'other_income', coalesce(mo.other_income, 0),
        'spent', coalesce(mo.spent, 0),
        'salaries', coalesce(mo.salaries, 0)
      ) order by r.month_start)
      from requested r
      left join monthly mo on mo.month_start = r.month_start
    ), '[]'::jsonb),
    jsonb_build_object(
      'investor_support', coalesce(sum(investor_support), 0),
      'operating_cash', coalesce(sum(cafe_income + other_income - spent), 0),
      'first_order_month', (select min(month_start) from order_months),
      'first_investment_month', min(month_start) filter (where investor_support > 0)
    )
  into v_months, v_totals
  from monthly;

  return jsonb_build_object('months', v_months, 'totals', v_totals);
end;
$$;

revoke all on function public.get_accounting_monthly_cashflow(integer)
  from public, anon, authenticated;
grant execute on function public.get_accounting_monthly_cashflow(integer)
  to authenticated;

-- 261's monthly breakdown still adds up to the cash flow's spent.
create or replace function public.get_accounting_monthly_breakdown(
  p_month_count integer default 12
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_month_count integer := greatest(1, least(coalesce(p_month_count, 12), 36));
  v_current_month date := date_trunc('month', timezone('Asia/Tashkent', now()))::date;
  v_first_month date;
  v_rows jsonb;
  v_income jsonb;
begin
  if not public.current_staff_can_access('expenses') then
    raise exception 'Accounting access is required' using errcode = '42501';
  end if;

  v_first_month := (v_current_month - ((v_month_count - 1) * interval '1 month'))::date;

  with spending as (
    select date_trunc('month', e.expense_date)::date as month_start,
      coalesce(nullif(e.category, ''), 'other') as category,
      greatest(0, round(coalesce(e.amount, 0)::numeric)) as amount
    from public.expenses e
    where e.expense_date >= v_first_month
      and e.entry_type <> 'income'
    union all
    select date_trunc('month', p.paid_date)::date, 'salaries', greatest(0, round(coalesce(p.amount, 0)::numeric))
    from public.employee_salary_payments p
    where p.paid_date >= v_first_month
    union all
    select date_trunc('month', b.bonus_date)::date, 'salaries', greatest(0, round(coalesce(b.amount, 0)::numeric))
    from public.employee_salary_bonuses b
    where b.accrues_to_salary is not true and b.bonus_date >= v_first_month
  ),
  grouped as (
    select month_start, category, sum(amount) as amount
    from spending
    where month_start <= v_current_month
    group by month_start, category
    having sum(amount) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month_start', month_start,
    'category', category,
    'amount', amount
  ) order by month_start, amount desc), '[]'::jsonb)
  into v_rows
  from grouped;

  with paid_orders as (
    select
      date_trunc('month', timezone('Asia/Tashkent', coalesce(o.paid_at, o.created_at)))::date as month_start,
      coalesce(o.order_type::text, 'dine_in') as order_type,
      coalesce(o.price_mode::text, 'regular') as price_mode,
      greatest(0, round(coalesce(o.total, 0)::numeric)) as amount
    from public.orders o
    where o.status::text is distinct from 'cancelled'
      and o.payment_status::text is distinct from 'cancelled'
      and (
        o.paid_at is not null
        or (o.payment_status::text = 'paid' or o.status::text in ('paid', 'completed'))
      )
      and coalesce(o.paid_at, o.created_at) >= (v_first_month::timestamp at time zone 'Asia/Tashkent')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month_start', month_start,
    'order_type', order_type,
    'price_mode', price_mode,
    'order_count', order_count,
    'amount', amount
  ) order by month_start, amount desc), '[]'::jsonb)
  into v_income
  from (
    select month_start, order_type, price_mode, count(*) as order_count, sum(amount) as amount
    from paid_orders
    where month_start between v_first_month and v_current_month
    group by month_start, order_type, price_mode
  ) grouped_income;

  return jsonb_build_object('spending', v_rows, 'income', v_income);
end;
$$;

revoke all on function public.get_accounting_monthly_breakdown(integer)
  from public, anon, authenticated;
grant execute on function public.get_accounting_monthly_breakdown(integer)
  to authenticated;

notify pgrst, 'reload schema';

commit;
