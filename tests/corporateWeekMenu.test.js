import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  CORPORATE_MEALS,
  CORPORATE_MENU_DAYS,
  CORPORATE_WEEK_COPY,
  corporateMenuDay,
  corporateMenuDayIndex,
  corporateMenuDays,
} from '../src/lib/corporateWeekMenu.js'

const LANGS = ['uz', 'ru', 'en']
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('the two-week corporate menu has three named meals for each of its 14 days in every language', () => {
  for (const lang of LANGS) {
    // GIVEN the menu in one language
    const days = corporateMenuDays(lang)
    // THEN every day has a weekday, a week and three meals with a main dish and sides
    assert.equal(days.length, CORPORATE_MENU_DAYS)
    days.forEach((day, index) => {
      assert.equal(day.index, index)
      assert.equal(day.week, index < 7 ? 1 : 2)
      assert.ok(day.weekday)
      for (const meal of CORPORATE_MEALS) {
        assert.ok(day.meals[meal].main, `${lang} ${index} ${meal}`)
        assert.ok(day.meals[meal].sides.length >= 2, `${lang} ${index} ${meal}`)
        for (const side of day.meals[meal].sides) assert.ok(side)
      }
    })
    // Breakfast and dinner repeat weekly; lunch follows the chef's two-week list.
    assert.deepEqual(days[0].meals.breakfast, days[7].meals.breakfast)
    assert.deepEqual(days[6].meals.dinner, days[13].meals.dinner)
    assert.notDeepEqual(days[0].meals.lunch, days[7].meals.lunch)
  }
  assert.equal(corporateMenuDay(0, 'uz').meals.lunch.main, 'Tovuq oyog‘i va kartoshka pyuresi')
  assert.equal(corporateMenuDay(11, 'ru').meals.lunch.main, 'Лагман')
  assert.equal(corporateMenuDay(5, 'en').meals.dinner.main, 'Mashkichiri')
  assert.deepEqual(corporateMenuDay(0, 'en').meals.lunch.sides, ['Mastava', 'Achichuk salad', 'Bread, compote'])
  // An unknown language reads as Russian and an index wraps round the 14 days.
  assert.equal(corporateMenuDay(15, 'de').weekday, 'Вторник')
  assert.equal(corporateMenuDay(-1, 'en').weekday, 'Sunday')
})

test('the menu day follows the Tashkent calendar and alternates weeks', () => {
  // GIVEN Saturday 19 December 2026, 13:00 in Tashkent
  const saturday = Date.parse('2026-12-19T08:00:00Z')
  const index = corporateMenuDayIndex(saturday)
  // THEN the day is a Saturday, the next week is the other week, and two weeks later it repeats
  assert.equal(index % 7, 5)
  assert.equal(corporateMenuDayIndex(saturday + 7 * 86_400_000), (index + 7) % 14)
  assert.equal(corporateMenuDayIndex(saturday + 14 * 86_400_000), index)
  // 20:00 UTC is already Sunday in Tashkent.
  assert.equal(corporateMenuDayIndex(Date.parse('2026-12-19T20:00:00Z')) % 7, 6)
})

test('the week menu copy has one shape in three languages and promises no price, minimum or fee', () => {
  const shape = value => (typeof value === 'function' ? 'fn' : Array.isArray(value) ? value.map(shape) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, shape(value[key])])) : typeof value)
  for (const lang of LANGS) assert.deepEqual(shape(CORPORATE_WEEK_COPY[lang]), shape(CORPORATE_WEEK_COPY.ru), lang)
  const source = read('src/lib/corporateWeekMenu.js')
  assert.doesNotMatch(source.replace(/^\/\/.*$/gm, ''), /\d{2,3}[  ]?000|минимальн|minimum|minimal|бесплатн|bepul|free|cost_price|menu_item_costs/i)

  // The page shows it between the hero and the calculator, without spinners, alerts or fetches.
  const intro = read('src/components/CorporateSetsIntro.jsx')
  const week = read('src/components/CorporateWeekMenu.jsx')
  assert.match(intro, /<CorporateWeekMenu lang=\{lang\} calculatorHref="#team-order" \/>\s*<section id="team-order"/)
  assert.doesNotMatch(week, /supabase|fetch\(|Loader2|animate-spin|alert\(|console\.log|toLocaleString|#[0-9A-Fa-f]{6}\b|text-\[(7|8|9|10|11)px\]/)
  // The carousel is a real scroller (wheel, trackpad, swipe, mouse drag), can be paused, and
  // never drifts by itself under reduced motion.
  assert.match(week, /aria-pressed=\{paused\}/)
  assert.match(week, /<div ref=\{scrollerRef\} className="lux-day-marquee/)
  assert.match(week, /addEventListener\('pointermove', onMove\)/)
  assert.match(week, /if \(last && !held && !still\(\)\) \{/)
  assert.match(week, /const still = \(\) => Boolean\(reduceMotion\?\.matches\)/)
  const css = read('src/index.css')
  assert.match(css, /\.zk-lux \.lux-day-marquee \{\s*overflow-x: auto;/)
  assert.doesNotMatch(css, /lux-day-track \{[^}]*animation:/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.zk-lux \.lux-day-track \{ padding-inline: 16px; \}\s*\.zk-lux \.lux-day-track-copy,\s*\.zk-lux \.lux-day-pause \{ display: none; \}/)
})
