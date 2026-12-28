import { agentClientId } from '../../_lib/agentToken.js'

export function json(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

export function methodNotAllowed(res, allowed = ['POST']) {
  res.setHeader('Allow', allowed.join(', '))
  return json(res, 405, { error: 'Method not allowed' })
}

export async function readJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (chunks.length === 0) return {}
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

/**
 * The caller's token. An outside agent's token counts as none: agents may only read,
 * through /api/mcp, while these endpoints act with the service role for the signed-in person.
 */
export function getBearerToken(req) {
  const header = req.headers.authorization || ''
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1] || ''
  return agentClientId(token) ? '' : token
}
