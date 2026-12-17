-- Investor alert for every deleted expense ("Расход удалён").
--
-- New expenses are announced in the Investor group (salary_events, 144); a
-- deletion was silent, so a deleted and re-entered expense looked like a
-- duplicate. Owner's rule (17 Dec 2026): removing an expense is always sent to
-- the group.
--
-- The trigger sits on public.expenses itself, so every path (Accounting, Daily
-- Bazaar delete RPC, service writes) is covered and no UI can skip it. It reuses
-- the Investor queue ingredient_investor_notifications (189, 259, 270, 277):
-- event wake-ups (219), the retry sweep, compare-and-set claims and the
-- salary_events target. The snapshot is immutable: the deleted row, who deleted
-- it, and the month's expense total after the deletion. Income rows stay silent.
-- No historical backfill.
-- Deploy the Telegram sender that renders expense_deleted events before applying.

begin;
set local lock_timeout = '5s';

alter table public.ingredient_investor_notifications
  drop constraint if exists ingredient_investor_notifications_event_type_check;
alter table public.ingredient_investor_notifications
  add constraint ingredient_investor_notifications_event_type_check
  check (event_type in ('created', 'updated', 'archived', 'restored', 'month_closed', 'month_reopened',
    'menu_price_changed', 'inventory_added', 'inventory_count_changed', 'expense_deleted'));

create or replace function public.queue_expense_delete_investor_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_name text;
  v_month_start date := date_trunc('month', old.expense_date)::date;
  v_month_total numeric;
begin
  if old.entry_type is distinct from 'expense' then
    return old;
  end if;

  if auth.uid() is not null then
    select coalesce(nullif(btrim(full_name), ''), nullif(btrim(email), ''))
      into v_actor_name from public.profiles where id = auth.uid();
  end if;

  -- After-row triggers see the whole statement's result, so this is the month
  -- as it stands once the expense is gone.
  select coalesce(sum(amount), 0)
    into v_month_total
    from public.expenses
   where entry_type = 'expense'
     and expense_date >= v_month_start
     and expense_date < (v_month_start + interval '1 month')::date;

  insert into public.ingredient_investor_notifications(product_key, event_type, snapshot)
  values ('expense:' || old.id, 'expense_deleted', jsonb_build_object(
    'event_type', 'expense_deleted',
    'expense_id', old.id,
    'amount', old.amount,
    'expense_date', old.expense_date,
    'category', old.category,
    'vendor', old.vendor,
    'description', old.description,
    'created_by_name', old.created_by_name,
    'actor_name', coalesce(v_actor_name, 'Система'),
    'month_total', v_month_total,
    'changed_at', now()
  ));
  return old;
end;
$$;

revoke all on function public.queue_expense_delete_investor_notification() from public, anon, authenticated;

drop trigger if exists queue_expense_delete_investor_notification on public.expenses;
create trigger queue_expense_delete_investor_notification
after delete on public.expenses
for each row execute function public.queue_expense_delete_investor_notification();

commit;
