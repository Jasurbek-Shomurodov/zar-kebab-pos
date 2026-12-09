-- Disconnect an employee's Telegram account from the POS.
--
-- Connecting already exists: create_employee_salary_telegram_link() (107)
-- issues a 30-minute single-use token that Employees shows as a QR code and a
-- t.me/<bot>?start=employee_<token> link; the webhook binds the chat when the
-- employee presses Start.
--
-- Disconnecting removes the employee's link row, so private salary messages,
-- KPI estimates and attendance check-ins stop for that Telegram account until
-- it is connected again. Any unused connect token on the row goes with it.
-- Sent-message history (delivery tables) is kept. Only staff who can write
-- Accounting may disconnect; the table itself stays read-only to clients.
begin;
set local lock_timeout = '5s';

create or replace function public.disconnect_employee_salary_telegram_link(
  target_salary_profile_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  if not public.current_staff_can_write('expenses') then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  delete from public.employee_salary_telegram_links
  where salary_profile_id = target_salary_profile_id;
  get diagnostics v_deleted = row_count;

  -- Idempotent: a retried call after a timeout finds nothing and returns false.
  return v_deleted > 0;
end;
$$;

revoke all on function public.disconnect_employee_salary_telegram_link(uuid) from public, anon;
grant execute on function public.disconnect_employee_salary_telegram_link(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
