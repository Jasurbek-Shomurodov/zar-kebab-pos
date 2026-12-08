import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildDarkThemeCss } from '../scripts/build-dark-theme.mjs'

function source(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
}

test('Vite regenerates the gitignored dark theme stylesheet so new colour classes are covered', () => {
  assert.match(source('vite.config.js'), /plugins: \[darkThemePlugin\(\), react\(\)/)
  assert.match(source('.gitignore'), /^src\/styles\/dark-theme\.css$/m)
})

test('dark palette is screen-only and remaps neutral surfaces but not brand orange', () => {
  const css = buildDarkThemeCss()
  assert.match(css, /^@media screen \{/m)
  assert.match(css, /html\[data-theme="dark"\] \.bg-white \{ background-color: #1c1917; \}/)
  assert.match(css, /html\[data-theme="dark"\] \.text-\\\[\\#1F2937\\\] \{ color: #f3eee9; \}/)
  assert.doesNotMatch(css, /\.bg-\\\[\\#ff5a00\\\] \{/)
  assert.match(css, /\.text-\\\[\\#1d7a52\\\] \{ color: #4cc38a; \}/)
  assert.match(source('src/main.jsx'), /import '\.\/styles\/dark-theme\.css'/)
})

test('dark palette keeps forced overrides and status tints visible', () => {
  const css = buildDarkThemeCss()
  // Tech card unit price is a forced light surface; it must not stay white on dark.
  assert.match(css, /\.\\!bg-\\\[\\#f6f5f3\\\] \{ background-color: #131110 !important; \}/)
  // Invalid ingredient picker keeps a red tint and a readable red border.
  assert.match(css, /\.bg-\\\[\\#fdf3f3\\\] \{ background-color: #3a1c1a; \}/)
  assert.match(css, /\.border-\\\[\\#c4262c\\\] \{ border-color: #e0645c; \}/)
  assert.doesNotMatch(css, /\\!border-white\\\/25/)
})

test('pale status tints keep their hue and status inks stay readable on dark', () => {
  const css = buildDarkThemeCss()
  const rule = (cls, prop) => {
    const selector = `html[data-theme="dark"] .${cls.replace(/[^a-zA-Z0-9_-]/g, '\\$&')} { ${prop}: `
    const at = css.indexOf(selector)
    return at === -1 ? undefined : css.slice(at + selector.length, at + selector.length + 7)
  }
  // Status surfaces must not collapse into the neutral muted card.
  for (const cls of ['bg-green-50', 'bg-amber-50', 'bg-blue-50', 'bg-violet-100']) {
    assert.notEqual(rule(cls, 'background-color'), '#181513', cls)
  }
  // Greys written as hex and warm cream paper still remap to neutral greys.
  assert.equal(rule('border-[#D1D5DB]', 'border-color'), '#463d36')
  assert.equal(rule('bg-[#FAF6EE]', 'background-color'), '#181513')
  // Tailwind status inks switch to their light 300 shade; brand orange stays.
  assert.equal(rule('text-blue-700', 'color'), '#93c5fd')
  assert.equal(rule('text-red-700', 'color'), '#fca5a5')
  assert.equal(rule('text-[#ff5a00]', 'color'), undefined)
})

test('every staff top bar carries the light/dark toggle at the top right', () => {
  // AppShell renders the shared top bar (one copy of the header), which places the page actions before the toggle.
  assert.match(source('src/components/AppShell.jsx'), /<WorkspaceTopBar\s+lang=\{state\.lang\}[\s\S]*?>\s*\{headerActions\}\s*<\/WorkspaceTopBar>/)
  assert.match(source('src/components/WorkspaceTopBar.jsx'), /\{children\}\s*<ThemeToggle lang=\{lang\} \/>/)
  assert.match(source('src/pages/WaiterOrder.jsx'), /<ThemeToggle lang=\{lang\}/)
  assert.match(source('src/pages/PublicMenu.jsx'), /<ThemeToggle lang=\{lang\}/)
  assert.match(source('src/pages/PublicVacancies.jsx'), /<ThemeToggle lang=\{lang\}/)
})

test('dark-theme devices get a dark first frame and a dark browser bar', () => {
  const html = source('index.html')
  const theme = source('src/lib/theme.js')
  const shell = buildDarkThemeCss().match(/--ws-background: (#[0-9a-f]{6});/)[1]
  // Safari tints its bars from the first paint, so index.html must be dark before React starts.
  assert.match(html, /localStorage\.getItem\('zar-theme'\)/)
  assert.match(html, /location\.pathname !== '\/telegram'/)
  assert.ok(html.includes(`.boot-dark, .boot-dark body { background-color: ${shell} }`))
  assert.ok(html.includes(`.content = '${shell}'`))
  assert.ok(theme.includes(`dark: '${shell}'`))
  assert.match(theme, /bar\.setAttribute\('content', dark \? BAR_COLOR\.dark : BAR_COLOR\.light\)/)
  assert.match(source('src/main.jsx'), /React\.useEffect\(releaseBootTheme, \[\]\)/)
  // The root element carries the page colour as well as the body.
  assert.ok(buildDarkThemeCss().includes(`html[data-theme="dark"] { background-color: ${shell}; }`))
  assert.match(source('src/index.css'), /^html \{ background-color: #fdf8f4; \}/m)
})

test('the staff shell colour fills behind iOS Safari toolbars in both themes', () => {
  const html = source('index.html')
  // iOS 26 Safari leaves fixed layers short of its floating toolbar unless the page covers the viewport.
  assert.match(html, /<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*"/)
  assert.match(html, /<meta name="color-scheme" content="light" \/>/)
  assert.ok(html.includes(`querySelector('meta[name="color-scheme"]').content = 'dark'`))
  assert.match(source('src/lib/theme.js'), /scheme\.setAttribute\('content', dark \? 'dark' : 'light'\)/)
  const shell = source('src/components/AppShell.jsx')
  assert.match(shell, /fixed inset-0 [^"]*pb-\[env\(safe-area-inset-bottom\)\] pl-\[env\(safe-area-inset-left\)\] pr-\[env\(safe-area-inset-right\)\]/)
})

test('theme follows the system until chosen and only applies while a themed screen is mounted', () => {
  const theme = source('src/lib/theme.js')
  assert.match(theme, /const dark = scopes > 0 && current === 'dark'\n\s*if \(dark\) root\.setAttribute\('data-theme', 'dark'\)/)
  assert.match(theme, /useLayoutEffect/)
  assert.match(theme, /readSavedTheme\(\) \|\| \(systemDark\?\.matches \? 'dark' : 'light'\)/)
})
