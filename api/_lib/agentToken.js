/**
 * The OAuth client an access token was issued to (an outside agent, see
 * api/assistant/_lib/mcp.js), '' for the app's own sessions. The claim is part of the
 * signed token, so removing it makes the token invalid.
 */
export function agentClientId(token) {
  try {
    return String(JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')).client_id || '')
  } catch {
    return ''
  }
}
