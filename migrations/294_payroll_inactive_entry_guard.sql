-- 294: no new fines or manual bonuses for staff who have left.
-- An inactive or archived employee can only receive the final salary payment.
-- Automatic KPI bonuses and late-check-in fines may still land on or before the
-- last working day (the KPI cron finalizes a shift after deactivation).
-- Insert-only: existing history is never touched.

create or replace function public.guard_salary_entry_employment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry_date date := (to_jsonb(new) ->> tg_argv[0])::date;
  v_source text := coalesce(to_jsonb(new) ->> 'source_type', 'manual');
  v_is_active boolean;
  v_ended_at date;
  v_deleted_at timestamptz;
begin
  select salary_profile.is_active, salary_profile.ended_at, salary_profile.deleted_at
    into v_is_active, v_ended_at, v_deleted_at
  from public.employee_salary_profiles salary_profile
  where salary_profile.id = new.salary_profile_id;

  if not found then
    return new;
  end if;

  if v_deleted_at is not null then
    raise exception 'salary_profile_archived' using errcode = 'P0001';
  end if;

  if v_is_active is false then
    if v_source = 'manual' then
      raise exception 'salary_profile_inactive' using errcode = 'P0001';
    end if;
    if v_ended_at is not null and v_entry_date > v_ended_at then
      raise exception 'salary_entry_after_employment' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_salary_entry_employment() from public, anon, authenticated;

drop trigger if exists guard_salary_entry_employment on public.employee_salary_fines;
create trigger guard_salary_entry_employment
  before insert on public.employee_salary_fines
  for each row execute function public.guard_salary_entry_employment('fine_date');

drop trigger if exists guard_salary_entry_employment on public.employee_salary_bonuses;
create trigger guard_salary_entry_employment
  before insert on public.employee_salary_bonuses
  for each row execute function public.guard_salary_entry_employment('bonus_date');
