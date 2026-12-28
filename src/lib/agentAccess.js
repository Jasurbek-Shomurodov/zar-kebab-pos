import { canViewPage } from './permissions.js'

/** People connect outside AI agents with their own account; it needs the assistant feature (api/assistant/_lib/mcp.js checks again). */
export function canConnectAgent(profile) {
  return profile?.status === 'active' && canViewPage(profile, 'assistant')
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

// Anyone can register an agent under any name, so an approval may only be sent
// to Claude, ChatGPT or an app on the person's own computer (Claude Code).
const WEB_CALLBACKS = [
  /^https:\/\/claude\.(?:ai|com)\/api\/mcp\/auth_callback$/,
  /^https:\/\/chatgpt\.com\/connector_platform_oauth_redirect$/,
  /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/,
]

/** Also takes the full way back to the agent, with the code or error added to the address. */
export function isKnownAgentAddress(uri) {
  try {
    const url = new URL(uri)
    if (WEB_CALLBACKS.some(pattern => pattern.test(String(uri).split(/[?#]/)[0]))) return true
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}
