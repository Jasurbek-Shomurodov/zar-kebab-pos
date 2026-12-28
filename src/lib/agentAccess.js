import { canViewPage, normalizeRole } from './permissions.js'

/** Outside AI agents connect only as an active Viewer with the assistant feature (api/assistant/_lib/mcp.js checks again). */
export function canConnectAgent(profile) {
  return profile?.status === 'active' && normalizeRole(profile.role) === 'viewer' && canViewPage(profile, 'assistant')
}

/** Where the browser goes after the decision, shown so a stranger's request stands out. */
export function redirectHost(uri) {
  try {
    const url = new URL(uri)
    return url.host || url.protocol
  } catch {
    return String(uri || '')
  }
}

/**
 * Signing out ends every session of the account, connected agents included. The
 * agents' Viewer account signs out of this browser only, or approving an agent and
 * going back to your own account would disconnect it. To cut agents off, disable the account in Team.
 */
export function signOutScope(profile) {
  return canConnectAgent(profile) ? 'local' : 'global'
}
