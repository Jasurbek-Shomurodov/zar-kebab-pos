import test from 'node:test'
import assert from 'node:assert/strict'
import { HELP, L } from '../src/components/analysis/analysisText.js'

// Every Financial analysis label and help text exists in all three languages.
test('Financial analysis labels and help text cover uz, ru and en alike', () => {
  for (const [name, table] of [['L', L], ['HELP', HELP]]) {
    assert.deepEqual(Object.keys(table).sort(), ['en', 'ru', 'uz'], name)
    const keys = Object.keys(table.en).sort()
    assert.ok(keys.length > 10, name)
    for (const lang of ['uz', 'ru']) assert.deepEqual(Object.keys(table[lang]).sort(), keys, `${name}.${lang}`)
  }
})
