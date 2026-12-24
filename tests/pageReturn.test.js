import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PAGE_RETURN_MIN_INTERVAL_MS, backgroundRefreshOutcome, watchPageReturn } from '../src/lib/pageReturn.js'

function fakeTarget() {
  const listeners = new Map()
  return {
    visibilityState: 'visible',
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type, handler) => { if (listeners.get(type) === handler) listeners.delete(type) },
    fire: type => listeners.get(type)?.(),
    count: () => listeners.size,
  }
}

test('coming back to the tab or window refreshes once per interval, never while hidden', () => {
  const win = fakeTarget(), doc = fakeTarget()
  let clock = 1_000, calls = 0
  const stop = watchPageReturn(() => { calls += 1 }, { win, doc, now: () => clock })

  win.fire('focus')
  assert.equal(calls, 0, 'the page has just loaded')

  clock += PAGE_RETURN_MIN_INTERVAL_MS
  doc.visibilityState = 'hidden'
  doc.fire('visibilitychange')
  assert.equal(calls, 0, 'leaving the tab is not a return')

  doc.visibilityState = 'visible'
  doc.fire('visibilitychange')
  win.fire('focus')
  assert.equal(calls, 1, 'visibilitychange and focus of one return count once')

  clock += PAGE_RETURN_MIN_INTERVAL_MS - 1
  win.fire('focus')
  assert.equal(calls, 1)
  clock += 1
  win.fire('focus')
  assert.equal(calls, 2)

  stop()
  assert.equal(win.count() + doc.count(), 0)
  clock += PAGE_RETURN_MIN_INTERVAL_MS
  win.fire('focus')
  assert.equal(calls, 2)
})

test('a background refresh never replaces unsaved edits or a save made while it was loading', () => {
  // Nothing happened meanwhile: the fresh rows are shown.
  assert.equal(backgroundRefreshOutcome({ editing: false, changesAtStart: 2, changesNow: 2 }), 'apply')
  // The admin started typing, or a save is running, while the request was out.
  assert.equal(backgroundRefreshOutcome({ editing: true, changesAtStart: 2, changesNow: 2 }), 'retry-later')
  // A save started and finished meanwhile: the fetched rows may be older than it.
  assert.equal(backgroundRefreshOutcome({ editing: false, changesAtStart: 2, changesNow: 3 }), 'retry-later')
  assert.equal(backgroundRefreshOutcome({ editing: true, changesAtStart: 2, changesNow: 3 }), 'retry-later')
})

test('Ingredients and Tech Cards re-read bazaar prices on return without a shimmer or losing edits', () => {
  const ingredients = readFileSync(new URL('../src/pages/BazaarIngredients.jsx', import.meta.url), 'utf8')
  assert.match(ingredients, /watchPageReturn\(\(\) => \{ loadIngredients\(\{ silent: true \}\) \}\)/)
  assert.match(ingredients, /if \(!silent\) \{\s*setLoading\(true\)/)
  assert.match(ingredients, /if \(silent && localChangesRef\.current !== localChangesAtStart\) return\s*setIngredients\(data \|\| \[\]\)\s*setLoadFailure\(null\)/)
  // Both local saves (ingredient and category) count as local changes.
  assert.equal(ingredients.match(/localChangesRef\.current \+= 1/g).length, 2)

  const techCards = readFileSync(new URL('../src/pages/TechCards.jsx', import.meta.url), 'utf8')
  assert.match(techCards, /\}, \[loaded, loadError, catalogReloadToken\]\)/)
  // Only the open editor counts as editing; a form left behind on the list does not block refreshes.
  assert.match(techCards, /const editing = saving \|\| \(Boolean\(menuItemId\) && Boolean\(form\) && techCardFingerprint\(form\) !== originalFingerprint\)/)
  const refresh = techCards.slice(techCards.indexOf('refreshCardsRef.current = () => {'), techCards.indexOf('const activeItems = useMemo'))
  assert.match(refresh, /if \(editingRef\.current\) \{\s*refreshPendingRef\.current = true\s*return\s*\}/)
  assert.match(refresh, /backgroundRefreshOutcome\(\{\s*editing: editingRef\.current, changesAtStart: savesAtStart, changesNow: savesRef\.current,\s*\}\)/)
  assert.match(refresh, /if \(outcome !== 'apply'\) \{[\s\S]*?return\s*\}\s*refreshAppliedRef\.current = true\s*setCardsError\(''\)\s*setCardsByItemId\(cards\)/)
  assert.doesNotMatch(refresh, /setCardsLoading/)
  // The waiting refresh runs when the editor is clean again, and the save counter moves with every save.
  assert.match(techCards, /if \(!editing && refreshPendingRef\.current\) refreshCardsRef\.current\(\)\s*\}, \[editing\]\)/)
  assert.match(techCards, /setSaving\(true\)\s*savesRef\.current \+= 1/)
  assert.match(techCards, /watchPageReturn\(\(\) => \{\s*setCatalogReloadToken\(token => token \+ 1\)\s*refreshCardsRef\.current\(\)\s*\}\)/)
})
