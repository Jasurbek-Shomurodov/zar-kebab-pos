// Generated pictures and PDFs draw text with Noto Sans, which has no arrows, ticks or emoji: a
// character without a glyph comes out as a small box of hex digits. The ones people type in
// recipes and notes come from the small symbol font (symbolFont.js); the rest are left out.
const SYMBOLS = '\\u2190-\\u2199\\u21a9\\u21aa\\u21b3\\u21d0-\\u21d5\\u2206\\u2211\\u2212\\u221a\\u221e\\u2248\\u2260\\u2264\\u2265\\u2460-\\u2469\\u25a0-\\u2600\\u2605\\u2606\\u2610-\\u2612\\u2639\\u263a\\u2665\\u26a0\\u26a1\\u2713-\\u2718\\u2733\\u2744\\u2764\\u2776-\\u2794\\u2798-\\u27af\\u27b1-\\u27be\\u2b05-\\u2b07\\u2b24'
const LETTERS = '\\t\\n\\r\\u0020-\\u007e\\u00a0-\\u0377\\u037a-\\u03e1\\u03f0-\\u03ff\\u0400-\\u052f\\u1e00-\\u1eff\\u2000-\\u2027\\u202f-\\u205f\\u2070\\u2071\\u2074-\\u208e\\u20a0-\\u20bf\\u2100-\\u215f'

const UNDRAWABLE = new RegExp(`[^${LETTERS}${SYMBOLS}]`, 'gu')
const SYMBOL_RUNS = new RegExp(`([${SYMBOLS}]+)`, 'u')

// Emoji that carry a meaning keep it as the closest plain symbol.
const PLAIN_SYMBOLS = {
  '✅': '✔', '☑': '✔', '❌': '✖', '❎': '✖', '⭐': '★', '🌟': '★',
  '👉': '→', '👈': '←', '👆': '↑', '👇': '↓', '☝': '↑',
  '⬛': '■', '⬜': '□', '🔴': '●', '🟢': '●', '🟡': '●', '🔵': '●',
}
const PLAIN_SYMBOL = new RegExp(Object.keys(PLAIN_SYMBOLS).join('|'), 'gu')

// Safe on a whole SVG too: its markup is plain ASCII, so only the text can change.
export function drawableText(value) {
  return String(value ?? '')
    .replace(PLAIN_SYMBOL, symbol => PLAIN_SYMBOLS[symbol])
    .replace(UNDRAWABLE, '')
}

// Alternates plain text (even indexes) with symbols that need the symbol font (odd indexes).
export function splitSymbolRuns(text) {
  return text.split(SYMBOL_RUNS)
}
