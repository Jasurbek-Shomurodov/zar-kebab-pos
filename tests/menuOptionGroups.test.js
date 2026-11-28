import test from 'node:test'
import assert from 'node:assert/strict'
import { editorToOptionGroups, editorToVariantCosts, optionGroupsToEditor } from '../src/lib/menuOptionGroups.js'

test('stored variants round-trip through the editor rows', () => {
  const stored = JSON.stringify([{
    id: 'variants',
    options: [
      { id: 'big', label_uz: 'Katta', label_ru: 'Большой', label_en: 'Big', price: 45000, stock_count: 3, public_hidden: true },
      { id: 'small', label: 'Kichik', price: 30000 },
    ],
  }])
  const rows = optionGroupsToEditor(stored, { big: 18000 })
  assert.equal(rows.length, 2)
  assert.deepEqual(
    { id: rows[0].id, name_en: rows[0].name_en, cost_price: rows[0].cost_price, public_hidden: rows[0].public_hidden },
    { id: 'big', name_en: 'Big', cost_price: 18000, public_hidden: true },
  )
  assert.equal(rows[1].name_ru, 'Kichik')
  assert.equal(rows[1].cost_price, '')

  const [group] = editorToOptionGroups(rows, '35 000')
  assert.equal(group.id, 'variants')
  assert.equal(group.required, true)
  assert.deepEqual(group.options.map(option => [option.id, option.price, option.price_delta]), [['big', 45000, 10000], ['small', 30000, 0]])
  assert.deepEqual(editorToVariantCosts(rows), { big: 18000 })
})

test('broken or empty variant input stays empty instead of throwing', () => {
  assert.deepEqual(optionGroupsToEditor('not json'), [])
  assert.deepEqual(optionGroupsToEditor(null), [])
  assert.deepEqual(editorToOptionGroups([{ name_uz: ' ', name_ru: '', name_en: '' }]), [])
  // Unsafe ids become stable slugs; costs ignore blank inputs.
  const [group] = editorToOptionGroups([{ id: 'Big Size!', name_en: 'Big', price: '1000' }])
  assert.equal(group.options[0].id, 'big_size')
  assert.equal(group.options[0].label_uz, 'Big')
  assert.deepEqual(editorToVariantCosts([{ id: 'a', cost_price: '' }, { id: 'b', cost_price: '1 200' }]), { b: 1200 })
})
