import { createClient } from '@supabase/supabase-js'
import { proxiedRestUrl } from './restProxy.js'

const env = import.meta.env || {}
const supabaseUrl = env.VITE_SUPABASE_URL
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY
const isBrowser = typeof window !== 'undefined'
const missingConfig = !supabaseUrl || !supabaseAnonKey

if (missingConfig && isBrowser) {
  console.error('[supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Check deployment environment variables.')
}

export const isSupabaseConfigured = !missingConfig

function withNoCacheHeaders(headers) {
  const next = new Headers(headers || {})
  next.set('Cache-Control', 'no-cache')
  next.set('Pragma', 'no-cache')
  return next
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-key',
  {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
    global: {
      fetch: (input, init = {}) => fetch(isBrowser ? proxiedRestUrl(input, supabaseUrl) : input, {
        ...init,
        cache: 'no-store',
        headers: withNoCacheHeaders(init.headers),
      }),
    },
  }
)

export async function getProfile(userId, { signal } = {}) {
  let query = supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()
  if (signal) query = query.abortSignal(signal)
  const { data, error } = await query
  if (error) throw error
  return data
}

export async function updateProfile(userId, updates) {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select()
    .single()
  return { data, error }
}

export async function deleteProfile(userId, { expectedStatus = '' } = {}) {
  try {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) return { error: sessionError }
    if (!session?.access_token) return { error: new Error('Authentication required.') }

    const response = await fetch('/api/auth/delete-user', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId, ...(expectedStatus ? { expectedStatus } : {}) }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { error: Object.assign(new Error(body.error || 'Could not delete user.'), { code: body.code, employees: body.employees }) }
    }
    return { error: null }
  } catch (error) {
    return { error }
  }
}

const BULK_DELETE_TIMEOUT_MS = 30000

// Removes still-pending sign-up requests in one request. Returns the IDs the server
// confirmed as removed; `unknown` means the request failed or timed out, so the
// caller must re-read the team before saying what happened.
export async function deletePendingProfiles(userIds) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), BULK_DELETE_TIMEOUT_MS)
  try {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) return { removedIds: [], failedIds: [], unknown: true, error: sessionError }
    if (!session?.access_token) return { removedIds: [], failedIds: [], unknown: true, error: new Error('Authentication required.') }

    const response = await fetch('/api/auth/delete-user', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userIds, expectedStatus: 'pending' }),
      signal: controller.signal,
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !Array.isArray(body.results)) {
      return { removedIds: [], failedIds: [], unknown: true, error: new Error(body.error || 'Could not delete users.') }
    }
    return {
      removedIds: body.results.filter(result => result.ok).map(result => result.userId),
      failedIds: body.results.filter(result => !result.ok).map(result => result.userId),
      unknown: false,
      error: null,
    }
  } catch (error) {
    return { removedIds: [], failedIds: [], unknown: true, error }
  } finally {
    clearTimeout(timer)
  }
}

export async function getAllProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
  return { data, error }
}
