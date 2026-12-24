// A page that loads its data once on open goes stale while its tab sits in the
// background: someone saves a Daily Bazaar purchase on another device and the
// prices shown here do not move. Calls back when the user comes back to the tab
// or window, at most once per interval. Returns the unsubscribe function.
export const PAGE_RETURN_MIN_INTERVAL_MS = 15_000

export function watchPageReturn(onReturn, {
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null,
  now = Date.now,
  minIntervalMs = PAGE_RETURN_MIN_INTERVAL_MS,
} = {}) {
  // The page has just loaded, so the first interval starts now.
  let lastAt = now()
  const handle = () => {
    if (doc?.visibilityState === 'hidden') return
    const at = now()
    if (at - lastAt < minIntervalMs) return
    lastAt = at
    onReturn()
  }
  win?.addEventListener('focus', handle)
  doc?.addEventListener('visibilitychange', handle)
  return () => {
    win?.removeEventListener('focus', handle)
    doc?.removeEventListener('visibilitychange', handle)
  }
}

// What a background refresh may do with the rows it fetched. Unsaved edits, a
// running save, or a save that finished while the request was out must never be
// replaced by it: the refresh is repeated once the page is clean again.
export function backgroundRefreshOutcome({ editing, changesAtStart, changesNow }) {
  return editing || changesAtStart !== changesNow ? 'retry-later' : 'apply'
}
