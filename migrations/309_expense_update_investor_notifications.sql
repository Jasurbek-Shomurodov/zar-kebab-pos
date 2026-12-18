-- Investor alert for every changed expense amount or category ("Расход изменён").
--
-- Owner's rule (18 Dec 2026): Accounting lets staff with expense write access
-- tap a manual expense to change its category or amount, and every such change
-- is sent to the Investor group, like a deletion (307).
--
-- The trigger sits on public.expenses, so every path is covered. It reuses the
-- Investor queue (ingredient_investor_notifications) and its sender. The
-- snapshot is immutable: before and after amount and category, who changed it,
-- and the month's expense total after the change. Income rows, and rows owned
-- by other screens (Daily Bazaar totals, payroll and staff-meal rows), stay
-- silent here. Closed months are still refused by guard_closed_accounting_month.
-- Deploy the Telegram sender that renders expense_updated events before applying.

begin;
set local lock_timeout = '5s';

alter table public.ingredient_investor_notifications
  drop constraint if exists ingredient_investor_notifications_event_type_check;
alter table public.ingredient_investor_notifications
  add constraint ingredient_investor_notifications_event_type_check
  check (event_type in ('created', 'updated', 'archived', 'restored', 'month_closed', 'month_reopened',
    'menu_price_changed', 'inventory_added', 'inventory_count_changed', 'expense_deleted', 'expense_updated'));

-- Categories that the Accounting form records by hand (MANUAL_EXPENSE_CATEGORIES plus 'other').
create or replace function public.is_manual_expense_category(p_category text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p_category, '') <> ''
    and p_category not in ('products_bazaar', 'employee_meals')
    and (p_category not like 'salary\_%' or p_category = 'salary_one_time')
$$;

create or replace function public.queue_expense_update_investor_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_name text;
  v_month_start date := date_trunc('month', new.expense_date)::date;
  v_month_total numeric;
begin
  if old.entry_type is distinct from 'expense' or new.entry_type is distinct from 'expense' then
    return new;
  end if;
  if old.amount is not distinct from new.amount and old.category is not distinct from new.category then
    return new;
  end if;
  if not (public.is_manual_expense_category(old.category) and public.is_manual_expense_category(new.category)) then
    return new;
  end if;

  if auth.uid() is not null then
    select coalesce(nullif(btrim(full_name), ''), nullif(btrim(email), ''))
      into v_actor_name from public.profiles where id = auth.uid();
  end if;

  select coalesce(sum(amount), 0)
    into v_month_total
    from public.expenses
   where entry_type = 'expense'
     and expense_date >= v_month_start
     and expense_date < (v_month_start + interval '1 month')::date;

  insert into public.ingredient_investor_notifications(product_key, event_type, snapshot)
  values ('expense:' || new.id, 'expense_updated', jsonb_build_object(
    'event_type', 'expense_updated',
    'expense_id', new.id,
    'previous_amount', old.amount,
    'amount', new.amount,
    'previous_category', old.category,
    'category', new.category,
    'expense_date', new.expense_date,
    'vendor', new.vendor,
    'description', new.description,
    'created_by_name', new.created_by_name,
    'actor_name', coalesce(v_actor_name, 'Система'),
    'month_total', v_month_total,
    'changed_at', now()
  ));
  return new;
end;
$$;

revoke all on function public.queue_expense_update_investor_notification() from public, anon, authenticated;

drop trigger if exists queue_expense_update_investor_notification on public.expenses;
create trigger queue_expense_update_investor_notification
after update of amount, category on public.expenses
for each row execute function public.queue_expense_update_investor_notification();

notify pgrst, 'reload schema';

commit;
