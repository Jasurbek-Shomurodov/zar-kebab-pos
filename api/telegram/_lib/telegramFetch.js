// Failures raised before a connection exists: Telegram received nothing, so
// repeating the request cannot duplicate a message.
const NOT_CONNECTED_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'])
const RETRY_DELAYS_MS = [1000, 3000]

function neverConnected(cause) {
  if (!cause) return false
  if (NOT_CONNECTED_CODES.has(cause.code) || cause.syscall === 'connect') return true
  return Array.isArray(cause.errors) && cause.errors.length > 0 && cause.errors.every(neverConnected)
}

// Retries only requests that never reached Telegram. A connection lost later has
// an unknown outcome and is thrown once, with its network code kept for the ledger.
export async function telegramFetch(url, options, {
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetch(url, options)
    } catch (error) {
      if (neverConnected(error?.cause) && attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt])
        continue
      }
      const code = error?.cause?.code || error?.cause?.errors?.[0]?.code
      if (!code) throw error
      throw Object.assign(new Error(`${error.message} (${code})`, { cause: error.cause }), { name: error.name })
    }
  }
}
