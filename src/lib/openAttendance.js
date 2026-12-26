// Days the daily salary job has not closed yet. Until it records a missing QR
// check-in as an absence, such a day still accrues base pay, so a balance shown
// or paid out before then would promise pay for a day nobody confirmed.
import { getTashkentClock } from './attendance.js'
import { loadSalaryRows } from './salaryData.js'
import { isWorkingRemotelyOn } from './salaryHistory.js'

// The job closes yesterday at 08:00 Tashkent; its watchdog retries at 09:00.
export const PREVIOUS_DAY_CLOSED_AT = '09:00'

export function listOpenAttendanceDates(now = new Date()) {
  const { date, time } = getTashkentClock(now)
  if (time >= PREVIOUS_DAY_CLOSED_AT) return [date]
  const previous = new Date(`${date}T12:00:00Z`)
  previous.setUTCDate(previous.getUTCDate() - 1)
  return [previous.toISOString().slice(0, 10), date]
}

/** Check-ins and Remote switches for the open days. An error means the balance is unknown, never "not checked in". */
export async function loadOpenAttendance(supabase, salaryProfileIds = null, now = new Date()) {
  const dates = listOpenAttendanceDates(now)
  const scoped = query => (salaryProfileIds ? query.in('salary_profile_id', salaryProfileIds) : query)
  const [checkins, workModes] = await Promise.all([
    loadSalaryRows(() => scoped(supabase.from('employee_attendance_checkins')
      .select('id, salary_profile_id, business_date').in('business_date', dates))),
    loadSalaryRows(() => scoped(supabase.from('employee_work_mode_changes')
      .select('id, salary_profile_id, effective_date, works_remotely_before, works_remotely'))),
  ])
  return {
    dates,
    checkins: checkins.data || [],
    workModeChanges: workModes.data || [],
    error: checkins.error || workModes.error || null,
  }
}

/** Marks the open days `getSalaryConfirmedBalance` must not pay for yet. */
export function withUnconfirmedDates(salaryProfile, { dates = [], checkins = [], workModeChanges = [] } = {}) {
  const changes = workModeChanges.filter(change => change.salary_profile_id === salaryProfile.id)
  return {
    ...salaryProfile,
    unconfirmed_dates: dates.filter(date => (
      !isWorkingRemotelyOn(date, changes, salaryProfile.works_remotely === true)
      && !checkins.some(checkin => (
        checkin.salary_profile_id === salaryProfile.id && String(checkin.business_date).slice(0, 10) === date
      ))
    )),
  }
}
