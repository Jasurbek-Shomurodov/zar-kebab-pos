import { createClient } from '@supabase/supabase-js'
import { getBearerToken, json, methodNotAllowed, readJson } from '../telegram/_lib/http.js'
import { addSalaryDateDays, getTashkentDate } from '../telegram/_lib/salaryMessages.js'

const PRIMARY_OWNER_EMAIL = 'dangerhoggish@gmail.com'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const missing = [
    !url && 'SUPABASE_URL or VITE_SUPABASE_URL',
    !key && 'SUPABASE_SERVICE_ROLE_KEY',
  ].filter(Boolean)

  if (missing.length) {
    throw Object.assign(new Error(`Server misconfigured: missing ${missing.join(', ')}`), { status: 500 })
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
}

function normalizedEmail(profile) {
  return String(profile?.email || '').trim().toLowerCase()
}

function hasTeamAccess(profile) {
  if (normalizedEmail(profile) === PRIMARY_OWNER_EMAIL) return true
  if (profile?.feature_access == null) return true
  return Array.isArray(profile.feature_access) && profile.feature_access.includes('team')
}

export function authorizeTeamDeletionRequester(requester) {
  if (!requester || requester.status !== 'active' || requester.role !== 'owner' || !hasTeamAccess(requester)) {
    throw Object.assign(new Error('Only an active owner with Team access can delete users.'), { status: 403 })
  }
}

export function authorizeTeamMemberDeletion(requester, target, targetId, expectedStatus = '') {
  authorizeTeamDeletionRequester(requester)
  if (!target || target.id !== targetId) {
    throw Object.assign(new Error('User not found.'), { status: 404 })
  }
  if (requester.id === targetId) {
    throw Object.assign(new Error('You cannot delete your own account.'), { status: 400 })
  }
  if (target.role === 'owner' || normalizedEmail(target) === PRIMARY_OWNER_EMAIL) {
    throw Object.assign(new Error('Owner accounts cannot be deleted.'), { status: 403 })
  }
  if (expectedStatus && target.status !== expectedStatus) {
    throw Object.assign(new Error(`User is no longer ${expectedStatus}.`), { status: 409 })
  }
}

// Employees whose own-order KPI still counts this account's orders on a day that is
// not finalized yet. Deleting the account clears orders.opened_by, and a finalized
// KPI day is immutable, so that bonus would be lost for good. Eligibility mirrors
// generate_daily_kpi_bonuses (migration 254).
export function kpiEmployeesUsingAccount({ accountId, rules, employees, lastFinalizedDate }) {
  const nextDate = lastFinalizedDate ? addSalaryDateDays(lastFinalizedDate, 1) : ''
  return employees.filter(employee => {
    if (nextDate && employee.ended_at && employee.ended_at < nextDate) return false
    if (nextDate && employee.deleted_at && getTashkentDate(new Date(employee.deleted_at)) <= nextDate) return false
    const own = rules
      .filter(rule => rule.salary_profile_id === employee.id)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from)
        || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
    // The rule in force on the next open day, plus every later one.
    const currentIndex = nextDate ? own.findIndex(rule => rule.effective_from <= nextDate) : -1
    const relevant = currentIndex < 0 ? own : own.slice(0, currentIndex + 1)
    return relevant.some(rule => rule.is_enabled
      && rule.sales_basis === 'employee_opened_orders'
      && (rule.order_opener_profile_id || employee.profile_id) === accountId)
  }).map(employee => employee.employee_name)
}

export async function assertAccountNotEarningKpi(supabase, accountId) {
  const [rules, employees, runs] = await Promise.all([
    supabase.from('employee_kpi_rules')
      .select('id,salary_profile_id,effective_from,created_at,is_enabled,sales_basis,order_opener_profile_id')
      .order('effective_from', { ascending: false }),
    supabase.from('employee_salary_profiles').select('id,employee_name,profile_id,ended_at,deleted_at'),
    supabase.from('employee_daily_kpi_runs').select('business_date').order('business_date', { ascending: false }).limit(1),
  ])
  const failed = [rules, employees, runs].find(result => result.error)
  if (failed) throw Object.assign(new Error(failed.error.message), { status: 500 })

  const names = kpiEmployeesUsingAccount({
    accountId,
    rules: rules.data || [],
    employees: employees.data || [],
    lastFinalizedDate: runs.data?.[0]?.business_date || '',
  })
  if (names.length) {
    throw Object.assign(new Error('This account still counts KPI for an employee.'), {
      status: 409, code: 'kpi_account_in_use', employees: names,
    })
  }
}

// One request removes a whole batch ("Remove all" pending requests). Auth and the
// profile read happen once; the per-account auth deletes run a few at a time.
export const MAX_BATCH_SIZE = 50
const DELETE_CONCURRENCY = 5

export function parseDeleteTargets(body) {
  const expectedStatus = String(body?.expectedStatus || '').trim()
  if (expectedStatus && expectedStatus !== 'pending') {
    throw Object.assign(new Error('Invalid expected status.'), { status: 400 })
  }
  const isBatch = Array.isArray(body?.userIds)
  const rawIds = isBatch ? body.userIds : [body?.userId]
  const targetIds = [...new Set(rawIds.map(id => String(id || '').trim()))]
  if (targetIds.length === 0 || targetIds.length > MAX_BATCH_SIZE || !targetIds.every(id => UUID_PATTERN.test(id))) {
    throw Object.assign(new Error('A valid user ID is required.'), { status: 400 })
  }
  // Bulk removal is only for requests that are still pending.
  if (isBatch && expectedStatus !== 'pending') {
    throw Object.assign(new Error('Batch deletion is limited to pending requests.'), { status: 400 })
  }
  return { isBatch, targetIds, expectedStatus }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  async function run() {
    while (next < items.length) {
      const index = next++
      results[index] = await worker(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

export async function deleteTeamMembers(supabase, requester, profiles, targetIds, expectedStatus) {
  return mapWithConcurrency(targetIds, DELETE_CONCURRENCY, async targetId => {
    const target = profiles.find(profile => profile.id === targetId)
    // A retry after a timed-out batch finds already-removed accounts gone: that is the wanted end state.
    if (!target && expectedStatus === 'pending') return { userId: targetId, ok: true, alreadyDeleted: true }
    try {
      authorizeTeamMemberDeletion(requester, target, targetId, expectedStatus)
      const { error: deleteError } = await supabase.auth.admin.deleteUser(targetId)
      if (deleteError) throw Object.assign(new Error(deleteError.message), { status: deleteError.status || 500 })
      return { userId: targetId, ok: true }
    } catch (error) {
      return { userId: targetId, ok: false, status: error.status || 500, error: error.message || 'Could not delete user.' }
    }
  })
}

export default async function handler(req, res) {
  if (req.method !== 'DELETE') return methodNotAllowed(res, ['DELETE'])

  try {
    const token = getBearerToken(req)
    if (!token) throw Object.assign(new Error('Authentication required.'), { status: 401 })

    const body = await readJson(req)
    const { isBatch, targetIds, expectedStatus } = parseDeleteTargets(body)

    const supabase = getSupabaseAdmin()
    const { data: { user: requesterUser }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !requesterUser) {
      throw Object.assign(new Error('Invalid or expired session.'), { status: 401 })
    }

    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id,email,role,status,feature_access')
      .in('id', [requesterUser.id, ...targetIds])

    if (profileError) throw Object.assign(new Error(profileError.message), { status: 500 })

    const requester = profiles?.find(profile => profile.id === requesterUser.id)

    if (isBatch) {
      // Refuse the whole batch up front when the requester may not delete anyone.
      authorizeTeamDeletionRequester(requester)
      const results = await deleteTeamMembers(supabase, requester, profiles || [], targetIds, expectedStatus)
      return json(res, 200, { ok: results.every(result => result.ok), results })
    }

    const [targetId] = targetIds
    const target = profiles?.find(profile => profile.id === targetId)
    authorizeTeamMemberDeletion(requester, target, targetId, expectedStatus)
    await assertAccountNotEarningKpi(supabase, targetId)

    const { error: deleteError } = await supabase.auth.admin.deleteUser(targetId)
    if (deleteError) throw Object.assign(new Error(deleteError.message), { status: deleteError.status || 500 })

    return json(res, 200, { ok: true })
  } catch (error) {
    return json(res, error.status || 400, {
      error: error.message || 'Could not delete user.',
      ...(error.code === 'kpi_account_in_use' ? { code: error.code, employees: error.employees } : {}),
    })
  }
}
