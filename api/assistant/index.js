import { createZarAssistant } from './_lib/assistant.js'
import { handleWithWebHandler } from './_lib/node.js'

// Created once per instance so the library's per-model cooldowns survive
// between requests. One function on purpose: the Hobby plan allows 12.
const assistant = createZarAssistant()
let mcp = null

/** /api/mcp and its OAuth metadata arrive here through the vercel.json rewrites. */
async function mcpServer() {
  if (!mcp) mcp = import('./_lib/mcp.js').then(module => module.createZarMcp())
  return mcp
}

/**
 * GET: today's shared free quota (Gemini, Groq). POST: one streamed answer (NDJSON).
 * With ?mcp=server|metadata: the read-only MCP server for outside AI agents.
 */
export default function handler(req, res) {
  const mode = new URL(req.url || '/', 'http://localhost').searchParams.get('mcp')
  if (mode) return handleWithWebHandler(req, res, async request => (await mcpServer()).handle(request, mode))
  return handleWithWebHandler(req, res, request => assistant.handle(request))
}
