import test from 'node:test'
import assert from 'node:assert/strict'
import { telegramFetch } from '../api/telegram/_lib/telegramFetch.js'

async function run(outcomes) {
  const originalFetch = globalThis.fetch
  const sleeps = []
  let calls = 0
  globalThis.fetch = async () => {
    const outcome = outcomes[Math.min(calls, outcomes.length - 1)]
    calls += 1
    if (outcome instanceof Error) throw outcome
    return outcome
  }
  try {
    const result = await telegramFetch('https://telegram.test', {}, { sleep: async ms => { sleeps.push(ms) } })
      .catch(error => error)
    return { result, calls, sleeps }
  } finally {
    globalThis.fetch = originalFetch
  }
}

const failure = cause => new TypeError('fetch failed', { cause })

test('a send that never connected to Telegram is retried', async () => {
  const response = { ok: true }
  for (const cause of [
    { code: 'UND_ERR_CONNECT_TIMEOUT' },
    { code: 'ETIMEDOUT', syscall: 'connect' },
    { code: 'ETIMEDOUT', errors: [{ code: 'ETIMEDOUT', syscall: 'connect' }, { code: 'ENETUNREACH', syscall: 'connect' }] },
  ]) {
    const { result, calls, sleeps } = await run([failure(cause), response])
    assert.equal(result, response)
    assert.equal(calls, 2)
    assert.deepEqual(sleeps, [1000])
  }
})

test('connection retries stop after three attempts and keep the network code', async () => {
  const { result, calls } = await run([failure({ code: 'ENOTFOUND' })])
  assert.equal(calls, 3)
  assert.equal(result.message, 'fetch failed (ENOTFOUND)')
})

test('a connection lost mid-send is never replayed', async () => {
  for (const code of ['ECONNRESET', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT']) {
    const { result, calls } = await run([failure({ code })])
    assert.equal(calls, 1)
    assert.equal(result.message, `fetch failed (${code})`)
  }
  assert.equal((await run([failure()])).calls, 1)
})
