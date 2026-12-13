-- Money the cafe owes outside payroll: suppliers, loans and other debts.
--
-- Financial analysis could show unpaid salary, rent and utilities, but a
-- supplier bill taken on credit or a loan was recorded nowhere, so the page
-- could not say how far in minus the cafe really is. A debt row is what is
-- still owed to one creditor today. The owner lowers the amount as it is paid
-- and closes the row when nothing is left; closed rows are kept, never
-- deleted. Debts are a statement of what is owed only: nothing is written to
-- expenses or Accounting, and a repayment is still recorded there as usual.
-- Apply before deploying the Financial analysis UI that reads these; without
-- it the page shows the position without other debts and hides the list.

begin;
set local lock_timeout = '5s';

create table if not exists public.business_debts (
  id uuid primary key,
  creditor text not null check (char_length(btrim(creditor)) between 1 and 120),
  kind text not null check (kind in ('supplier', 'loan', 'other')),
  amount bigint not null check (amount > 0 and amount <= 100000000000),
  due_date date,
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  closed_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz
);

create index if not exists business_debts_open_idx on public.business_debts (created_at) where closed_at is null;

alter table public.business_debts enable row level security;

drop policy if exists "feature_access_read_business_debts" on public.business_debts;
create policy "feature_access_read_business_debts"
  on public.business_debts for select
  to authenticated
  using (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis'));

-- Writes only through save_business_debt and close_business_debt.
revoke all on public.business_debts from public, anon, authenticated;
grant select on public.business_debts to authenticated;

-- Every debt that is still open, oldest first, with its total.
create or replace function public.get_business_debts()
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis')) then
    raise exception 'Financial analysis access is required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'can_edit', true,
    'total', coalesce((select sum(d.amount) from public.business_debts d where d.closed_at is null), 0),
    'debts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'creditor', d.creditor,
        'kind', d.kind,
        'amount', d.amount,
        'due_date', d.due_date,
        'note', d.note,
        'created_at', d.created_at,
        'changed_at', d.changed_at
      ) order by d.created_at, d.id)
      from public.business_debts d
      where d.closed_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_business_debts() from public, anon, authenticated;
grant execute on function public.get_business_debts() to authenticated;

-- Add a debt or change an open one. The caller makes the id, so saving the
-- same values again (a retry after a lost answer) changes nothing.
create or replace function public.save_business_debt(
  p_id uuid,
  p_creditor text,
  p_kind text,
  p_amount bigint,
  p_due_date date default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_creditor text := btrim(coalesce(p_creditor, ''));
  clean_note text := btrim(coalesce(p_note, ''));
  existing public.business_debts%rowtype;
begin
  if not (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis')) then
    raise exception 'Financial analysis access is required' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'A debt id is required' using errcode = '22023';
  end if;
  if char_length(clean_creditor) < 1 or char_length(clean_creditor) > 120 then
    raise exception 'Who the debt is owed to must be 1 to 120 characters' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('supplier', 'loan', 'other') then
    raise exception 'A debt must be a supplier debt, a loan or other' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000000 then
    raise exception 'A debt amount must be between 1 and 100 000 000 000' using errcode = '22023';
  end if;
  if char_length(clean_note) > 500 then
    raise exception 'A debt note can be at most 500 characters' using errcode = '22023';
  end if;

  select * into existing from public.business_debts where id = p_id for update;
  if found and existing.closed_at is not null then
    raise exception 'A paid-off debt cannot be changed' using errcode = '22023';
  end if;

  if not found then
    insert into public.business_debts (id, creditor, kind, amount, due_date, note, created_by, changed_by)
    values (p_id, clean_creditor, p_kind, p_amount, p_due_date, clean_note, auth.uid(), auth.uid());
  elsif (existing.creditor, existing.kind, existing.amount, existing.due_date, existing.note)
        is distinct from (clean_creditor, p_kind, p_amount, p_due_date, clean_note) then
    update public.business_debts
      set creditor = clean_creditor,
          kind = p_kind,
          amount = p_amount,
          due_date = p_due_date,
          note = clean_note,
          changed_by = auth.uid(),
          changed_at = now()
      where id = p_id;
  end if;

  return public.get_business_debts();
end;
$$;

revoke all on function public.save_business_debt(uuid, text, text, bigint, date, text) from public, anon, authenticated;
grant execute on function public.save_business_debt(uuid, text, text, bigint, date, text) to authenticated;

-- Mark a debt as paid off. The row stays for the record; closing it again is harmless.
create or replace function public.close_business_debt(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.current_staff_can_access('expenses') and public.current_staff_can_access('financial_analysis')) then
    raise exception 'Financial analysis access is required' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'A debt id is required' using errcode = '22023';
  end if;

  update public.business_debts
    set closed_at = now(), closed_by = auth.uid()
    where id = p_id and closed_at is null;
  if not found and not exists (select 1 from public.business_debts where id = p_id) then
    raise exception 'This debt was not found' using errcode = '22023';
  end if;

  return public.get_business_debts();
end;
$$;

revoke all on function public.close_business_debt(uuid) from public, anon, authenticated;
grant execute on function public.close_business_debt(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
