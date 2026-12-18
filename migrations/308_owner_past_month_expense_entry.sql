-- Owner switch in Settings for late expenses.
--
-- Expenses normally accept today or the previous three Tashkent days (166).
-- When the owner turns business_settings.past_month_expense_entry on, the
-- owner (only) may record expenses on any earlier date. Months closed as owner
-- profit stay locked by guard_closed_accounting_month (257); this switch never
-- opens them. Off by default, and only an active owner can change it.
begin;

alter table public.business_settings
  add column if not exists past_month_expense_entry boolean not null default false;

-- Only an active owner may change the switch, whatever path writes the row.
create or replace function public.guard_past_month_expense_entry_setting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_previous boolean := case when tg_op = 'UPDATE' then old.past_month_expense_entry else false end;
begin
  if new.past_month_expense_entry is distinct from v_previous and not public.is_owner() then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_past_month_expense_entry_setting() from public, anon, authenticated;

drop trigger if exists guard_past_month_expense_entry_setting on public.business_settings;
create trigger guard_past_month_expense_entry_setting
before insert or update of past_month_expense_entry on public.business_settings
for each row execute function public.guard_past_month_expense_entry_setting();

-- True when the caller is an active owner and the switch is on.
create or replace function public.past_month_expense_entry_open()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_owner() and coalesce((
    select s.past_month_expense_entry from public.business_settings s where s.id = 'default'
  ), false)
$$;

revoke all on function public.past_month_expense_entry_open() from public, anon;
grant execute on function public.past_month_expense_entry_open() to authenticated;

create or replace function public.set_past_month_expense_entry(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean := coalesce(p_enabled, false);
begin
  if not public.is_owner() then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  update public.business_settings
     set past_month_expense_entry = v_enabled,
         updated_at = now()
   where id = 'default';
  if not found then
    insert into public.business_settings (id, past_month_expense_entry)
    values ('default', v_enabled);
  end if;
  return v_enabled;
end;
$$;

revoke all on function public.set_past_month_expense_entry(boolean) from public, anon;
grant execute on function public.set_past_month_expense_entry(boolean) to authenticated;

-- Same three-day rule as 166, skipped only for the owner while the switch is on.
create or replace function public.enforce_expense_entry_date_window()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  tashkent_today date := (timezone('Asia/Tashkent', now()))::date;
  earliest_allowed date := tashkent_today - 3;
  enters_restricted_date boolean := tg_op = 'INSERT';
begin
  if tg_op = 'UPDATE' then
    enters_restricted_date := new.expense_date is distinct from old.expense_date
      or new.entry_type is distinct from old.entry_type;
  end if;

  if new.entry_type = 'expense'
    and new.expense_date < earliest_allowed
    and enters_restricted_date
    and not public.past_month_expense_entry_open()
  then
    raise exception 'Expense date must be on or after %', earliest_allowed
      using errcode = '22007';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_expense_entry_date_window() from public, anon, authenticated;

commit;
