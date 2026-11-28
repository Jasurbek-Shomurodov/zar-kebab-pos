import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

// Tech card ingredients (600 rows on 28 Nov 2026) and the ingredient catalog
// (470) grow toward PostgREST's 1000-row cap; a silently truncated list would
// show and save wrong recipe costs or hide ingredients from the pickers.
test('tech card, ingredient catalog and Bazaar pickers page their reads', () => {
  const techCards = read('src/pages/TechCards.jsx')
  for (const table of ['menu_item_tech_cards', 'menu_item_tech_card_ingredients', 'menu_item_tech_card_components', 'bazaar_product_catalog']) {
    assert.match(techCards, new RegExp(`collectPagedRows\\(\\(from, to\\) => supabase\\s*\\.from\\('${table}'\\)[\\s\\S]*?\\.range\\(from, to\\)\\)`), table)
  }
  for (const page of ['src/pages/BazaarIngredients.jsx', 'src/pages/DailyBazaar.jsx']) {
    assert.match(read(page), /collectPagedRows\(\(from, to\) => supabase\s*\.from\('bazaar_product_catalog'\)[\s\S]*?\.order\('product_key'\)\s*\.range\(from, to\)\)/, page)
  }
})
