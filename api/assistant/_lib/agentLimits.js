import { ToolError } from 'hoggish-assistant/server'

const WINDOW_MS = 60_000

/**
 * Keeps agents from crowding out the POS, which shares the same database: at
 * most `perMinute` questions per account, and `concurrent` reads at a time (the
 * rest wait their turn). Counted per server instance, so it is a brake, not an
 * exact quota.
 */
export function createAgentLimits({ perMinute = 30, concurrent = 3, now = Date.now } = {}) {
  const recent = new Map()
  const waiting = []
  let running = 0

  function count(userId) {
    const since = now() - WINDOW_MS
    for (const [id, times] of recent) {
      const kept = times.filter(time => time > since)
      if (kept.length) recent.set(id, kept)
      else recent.delete(id)
    }
    const times = recent.get(userId) || []
    if (times.length >= perMinute) {
      throw new ToolError(`Too many questions in one minute (at most ${perMinute}). Wait a minute, then ask for a longer period in one question instead of many short ones.`)
    }
    recent.set(userId, [...times, now()])
  }

  return async function limited(userId, run) {
    count(userId)
    // A finished read hands its place straight to the next one waiting.
    if (running >= concurrent) await new Promise(resolve => waiting.push(resolve))
    else running += 1
    try {
      return await run()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else running -= 1
    }
  }
}
