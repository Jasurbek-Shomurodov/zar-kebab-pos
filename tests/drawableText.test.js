import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { jsPDF } from 'jspdf'
import sharp from 'sharp'
import { drawableText, splitSymbolRuns } from '../src/lib/drawableText.js'
import { SYMBOL_FONT_BASE64 } from '../src/lib/symbolFont.js'
import { drawSymbolsInPdf } from '../src/lib/pdfText.js'
import { renderTechCardChangeImages } from '../api/telegram/_lib/techCardChangeImage.js'

const notoFont = weight => readFileSync(new URL(`../node_modules/notosans-fontface/fonts/NotoSans-${weight}.ttf`, import.meta.url))

// Reads the characters a TTF has glyphs for (cmap format 4).
function fontCharacters(font) {
  const characters = new Set()
  let cmap = 0
  for (let index = 0; index < font.readUInt16BE(4); index += 1) {
    if (font.toString('latin1', 12 + index * 16, 16 + index * 16) === 'cmap') cmap = font.readUInt32BE(20 + index * 16)
  }
  for (let index = 0; index < font.readUInt16BE(cmap + 2); index += 1) {
    const table = cmap + font.readUInt32BE(cmap + 8 + index * 8)
    if (font.readUInt16BE(table) !== 4) continue
    const segments = font.readUInt16BE(table + 6) / 2
    for (let segment = 0; segment < segments; segment += 1) {
      const end = font.readUInt16BE(table + 14 + segment * 2)
      const start = font.readUInt16BE(table + 16 + segments * 2 + segment * 2)
      for (let code = start; code <= end && code < 0xffff; code += 1) characters.add(code)
    }
  }
  return characters
}

test('every character kept for pictures and PDFs has a glyph in the font that draws it', () => {
  const symbols = fontCharacters(Buffer.from(SYMBOL_FONT_BASE64, 'base64'))
  const letterFonts = ['Regular', 'SemiBold', 'Bold', 'ExtraBold'].map(weight => fontCharacters(notoFont(weight)))
  const missing = []
  for (let code = 0x20; code < 0xffff; code += 1) {
    if (code >= 0xd800 && code <= 0xdfff) continue
    const character = String.fromCodePoint(code)
    if (/\p{Cn}|\p{Cc}/u.test(character) || drawableText(character) !== character) continue
    const fonts = splitSymbolRuns(character).length > 1 ? [symbols] : letterFonts
    if (fonts.some(font => !font.has(code))) missing.push(code.toString(16))
  }
  assert.deepEqual(missing, [])
})

test('arrows stay, emoji become plain symbols or are left out, and letters never change', () => {
  assert.equal(drawableText('← 2 та сосиска\n↑ 2 та тост\n→ 2 та тухум\n↓ бекон'), '← 2 та сосиска\n↑ 2 та тост\n→ 2 та тухум\n↓ бекон')
  assert.equal(drawableText('✅ тайёр ➡️ 1️⃣ 🔥иссиқ'), '✔ тайёр ➡ 1 иссиқ')
  const letters = 'Ўзбекча ғ қ ҳ ё, o‘zbekcha gʻ, 150–160°C, ½ × 2 Ω — «№1» 5 000 UZS'
  assert.equal(drawableText(letters), letters)
  assert.equal(drawableText(null), '')
})

const card = steps => ({ portion_count: 1, portion_cost: 1000, preparation_steps: steps, notes: '', ingredients: [], components: [] })
async function render(steps) {
  const [png] = await renderTechCardChangeImages({
    event_type: 'created', name: 'Английский завтрак', sale_price: 2000, changed_at: '2026-12-26T10:00:00Z', before: null, after: card(steps),
  })
  return sharp(png).raw().toBuffer()
}

test('the tech card picture draws arrows from the symbol font and skips unknown emoji', async () => {
  // Use the bundled fonts like the server does; a Mac would otherwise borrow its system fonts.
  process.env.PANGOCAIRO_BACKEND = 'fc'
  const [privateUse, blank] = await Promise.all([render('\ue000 тост'), render('тост')])
  assert.ok(privateUse.equals(blank))
  const glyph = (character, family) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><text x="10" y="50" font-size="40" font-family="${family}">${character}</text></svg>`)).raw().toBuffer()
  for (const arrow of '←↑→↓✔') {
    assert.ok((await glyph(arrow, 'Noto Sans')).equals(await glyph(arrow, 'Zar Symbols')), arrow)
  }
  assert.ok(!(await glyph('←', 'Noto Sans')).equals(await glyph('↑', 'Noto Sans')))
})

test('PDF text switches to the symbol font only for symbols and advances past them', () => {
  const doc = new jsPDF()
  doc.addFileToVFS('NotoSans.ttf', notoFont('Regular').toString('base64'))
  doc.addFont('NotoSans.ttf', 'NotoSans', 'normal')
  const drawn = []
  const drawText = doc.text
  doc.text = function record(text, x, y, options) {
    drawn.push({ text: [text].flat().join('|'), x, y, font: doc.getFont().fontName })
    return drawText.call(doc, text, x, y, options)
  }
  drawSymbolsInPdf(doc, 'NotoSans')
  doc.text(['обычный', '2 → 3 🔥'], 10, 20)
  assert.deepEqual(drawn.map(({ text, font }) => [text, font]), [['обычный', 'NotoSans'], ['2 ', 'NotoSans'], ['→', 'ZarSymbols'], [' 3 ', 'NotoSans']])
  assert.ok(drawn[1].x < drawn[2].x && drawn[2].x < drawn[3].x)
  assert.ok(drawn[1].y > drawn[0].y)
  assert.equal(doc.getFont().fontName, 'NotoSans')
  const symbols = '① ← ② → '.repeat(40).trim()
  const wrapped = doc.splitTextToSize(symbols, 100)
  assert.equal(wrapped.join(' '), symbols)
  for (const line of wrapped) {
    const width = splitSymbolRuns(line).reduce((sum, run, index) => {
      doc.setFont(index % 2 ? 'ZarSymbols' : 'NotoSans')
      return sum + (run ? doc.getTextWidth(run) : 0)
    }, 0)
    assert.ok(width <= 100, `${line} is ${width} mm`)
  }
  assert.ok(doc.output().length > 1000)
})
