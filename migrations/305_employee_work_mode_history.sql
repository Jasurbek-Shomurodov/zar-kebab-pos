-- Switching an employee between QR check-in and Remote (252) takes effect
-- from the Tashkent date of the switch, never on earlier days.
--
-- Before this, every reader used the profile's current works_remotely flag.
-- The daily-salary cron re-runs recent closed days (KPI retry lookback), so
-- after a Remote -> QR switch it recorded "No QR check-in" absences for the
-- days the employee was still remote (Javoxirbek 2026-12-09..13, Nasim
-- 2026-12-03, 07, 09), and the salary calendar showed those days as missed.
--
-- employee_work_mode_changes keeps one row per employee per Tashkent date of
-- a switch: the mode before the first switch that day and after the last.
-- employee_works_remotely_on(profile, date) answers the mode on a date: the
-- latest change on or before it, else the "before" of the first later
-- change, else the current flag. The history is seeded from the Investor
-- profile-change log (253), which recorded every switch since Remote exists.
begin;
set local lock_timeout = '5s';

create table if not exists public.employee_work_mode_changes (
  id                     uuid primary key default gen_random_uuid(),
  salary_profile_id      uuid not null references public.employee_salary_profiles(id) on delete cascade,
  effective_date         date not null,
  works_remotely_before  boolean not null,
  works_remotely         boolean not null,
  changed_at             timestamptz not null default now(),
  unique (salary_profile_id, effective_date)
);

alter table public.employee_work_mode_changes enable row level security;

drop policy if exists "expenses_read_employee_work_mode_changes"
  on public.employee_work_mode_changes;
create policy "expenses_read_employee_work_mode_changes"
  on public.employee_work_mode_changes for select
  to authenticated
  using (public.current_staff_can_access('expenses'));

-- Only the profile trigger (security definer) writes the history.
revoke all on table public.employee_work_mode_changes from public, anon, authenticated;
grant select on table public.employee_work_mode_changes to authenticated;

-- Seed from the switches already logged (first "before" and last "after" per day).
insert into public.employee_work_mode_changes (
  salary_profile_id, effective_date, works_remotely_before, works_remotely, changed_at
)
select distinct on (log.salary_profile_id, log.effective_date)
  log.salary_profile_id,
  log.effective_date,
  first_value(log.works_remotely_before) over day_window,
  last_value(log.works_remotely_after) over day_window,
  last_value(log.created_at) over day_window
from (
  select d.salary_profile_id, d.works_remotely_before, d.works_remotely_after, d.created_at,
    (d.created_at at time zone 'Asia/Tashkent')::date as effective_date
  from public.employee_profile_change_investor_notification_deliveries d
  join public.employee_salary_profiles p on p.id = d.salary_profile_id
  where d.works_remotely_before is not null
    and d.works_remotely_after is not null
    and d.works_remotely_before is distinct from d.works_remotely_after
) log
window day_window as (
  partition by log.salary_profile_id, log.effective_date
  order by log.created_at
  rows between unbounded preceding and unbounded following
)
order by log.salary_profile_id, log.effective_date, log.created_at
on conflict (salary_profile_id, effective_date) do nothing;

create or replace function public.employee_works_remotely_on(
  p_salary_profile_id uuid, p_date date
) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select c.works_remotely from public.employee_work_mode_changes c
      where c.salary_profile_id = p_salary_profile_id and c.effective_date <= p_date
      order by c.effective_date desc limit 1),
    (select c.works_remotely_before from public.employee_work_mode_changes c
      where c.salary_profile_id = p_salary_profile_id and c.effective_date > p_date
      order by c.effective_date asc limit 1),
    (select s.works_remotely from public.employee_salary_profiles s
      where s.id = p_salary_profile_id),
    false
  );
$$;

revoke all on function public.employee_works_remotely_on(uuid, date) from public, anon, authenticated;
grant execute on function public.employee_works_remotely_on(uuid, date) to authenticated, service_role;

-- Every switch, from any writer, lands on its Tashkent date.
create or replace function public.record_employee_work_mode_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.works_remotely is not distinct from old.works_remotely then
    return new;
  end if;

  insert into public.employee_work_mode_changes (
    salary_profile_id, effective_date, works_remotely_before, works_remotely, changed_at
  ) values (
    new.id,
    (now() at time zone 'Asia/Tashkent')::date,
    coalesce(old.works_remotely, false),
    coalesce(new.works_remotely, false),
    now()
  )
  on conflict (salary_profile_id, effective_date) do update
    set works_remotely = excluded.works_remotely,
        changed_at = excluded.changed_at;

  return new;
end;
$$;

revoke all on function public.record_employee_work_mode_change() from public, anon, authenticated;

drop trigger if exists record_employee_work_mode_change_trigger
  on public.employee_salary_profiles;
create trigger record_employee_work_mode_change_trigger
after update of works_remotely on public.employee_salary_profiles
for each row execute function public.record_employee_work_mode_change();

-- 269, with the mode of the closed day instead of today's flag.
create or replace function public.record_missing_checkin_absences(p_business_date date)
returns table (salary_profile_id uuid, absence_id uuid)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  -- Attendance starts 2026-10-15 (249); a shift is open until 04:00 next day.
  if p_business_date is null
    or p_business_date < date '2026-10-15'
    or timezone('Asia/Tashkent', now()) < (p_business_date + 1) + time '04:00'
  then
    return;
  end if;

  return query
  insert into public.employee_salary_absences as absence (salary_profile_id, absence_date, note)
  select salary_profile.id, p_business_date, 'No QR check-in'
  from public.employee_salary_profiles salary_profile
  where salary_profile.joined_at <= p_business_date
    and (salary_profile.ended_at is null or salary_profile.ended_at >= p_business_date)
    and not (salary_profile.is_active = false and salary_profile.ended_at is null)
    and (
      salary_profile.deleted_at is null
      or (timezone('Asia/Tashkent', salary_profile.deleted_at))::date > p_business_date
      or salary_profile.ended_at = p_business_date
    )
    and not public.employee_works_remotely_on(salary_profile.id, p_business_date)
    and not exists (
      select 1 from public.employee_attendance_checkins checkin
      where checkin.salary_profile_id = salary_profile.id
        and checkin.business_date = p_business_date
    )
  on conflict (salary_profile_id, absence_date) do nothing
  returning absence.salary_profile_id, absence.id;
end;
$$;

revoke all on function public.record_missing_checkin_absences(date) from public, anon, authenticated;
grant execute on function public.record_missing_checkin_absences(date) to service_role;

-- 254, with the mode of the KPI date: a remote day keeps the whole shift.
create or replace function public.employee_kpi_start_time(
  p_salary_profile_id uuid, p_business_date date, p_rule_start_time time
) returns time language sql stable set search_path = public as $$
  select case
    when p_business_date < date '2026-10-16' then coalesce(p_rule_start_time, time '00:00')
    when public.employee_works_remotely_on(p_salary_profile_id, p_business_date) then time '04:00'
    else (select date_trunc('minute', c.checked_in_at at time zone 'Asia/Tashkent')::time
          from public.employee_attendance_checkins c
          where c.salary_profile_id = p_salary_profile_id and c.business_date = p_business_date)
  end;
$$;
revoke all on function public.employee_kpi_start_time(uuid,date,time) from public, anon, authenticated;
grant execute on function public.employee_kpi_start_time(uuid,date,time) to service_role;

-- Restore the remote days: drop the automatic "No QR check-in" absences the
-- cron recorded on days the employee was remote. Manual absences (with an
-- author) stay. The delete is audited and clears any Telegram delivery row.
delete from public.employee_salary_absences absence
where absence.note = 'No QR check-in'
  and absence.created_by is null
  and public.employee_works_remotely_on(absence.salary_profile_id, absence.absence_date);

notify pgrst, 'reload schema';

commit;
