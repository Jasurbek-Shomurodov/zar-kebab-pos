import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// The deny rule in vercel.json runs at Vercel's firewall, before the app. Crawlers may read the public pages (the owner
// wants AI models to know the business); only the private side refuses the named AI-training and SEO crawlers.
const { routes } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
const refused = (host, path, userAgent) => routes.some(({ src, has, mitigate }) =>
  mitigate.action === 'deny' && new RegExp(src).test(path)
  && has.every(({ type, value }) => (type === 'host' ? value === host : new RegExp(`^${value}$`).test(userAgent))))

const AI = [
  'Mozilla/5.0 (compatible; GPTBot/1.4; +https://openai.com/gptbot)',
  'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
  'CCBot/2.0 (https://commoncrawl.org/faq/)',
]
const SCRAPERS = [
  'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
  'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)',
]
// People, search engines, AI search that sends visitors, link previews and the callers of our own APIs.
const ALLOWED = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
  'Mozilla/5.0 (compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot)',
  'Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)',
  'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  'Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'TelegramBot (like TwitterBot)',
  'vercel-cron/1.0',
]

const PUBLIC = [['www.zarkebab.uz', '/'], ['www.zarkebab.uz', '/menu'], ['www.zarkebab.uz', '/catering']]
const PRIVATE = [['admin.zarkebab.uz', '/'], ['admin.zarkebab.uz', '/admin/menu'], ['admin.zarkebab.uz', '/waiter/tables']]
const MACHINE = [['admin.zarkebab.uz', '/api/mcp'], ['admin.zarkebab.uz', '/api/telegram/webhook'], ['admin.zarkebab.uz', '/sb/rest/v1/orders'], ['admin.zarkebab.uz', '/.well-known/oauth-protected-resource/api/mcp'], ['admin.zarkebab.uz', '/robots.txt'], ['www.zarkebab.uz', '/robots.txt']]

test('crawlers read the public pages and are refused on the private side', () => {
  for (const agent of [...AI, ...SCRAPERS]) {
    for (const [host, path] of PUBLIC) assert.equal(refused(host, path, agent), false, `${agent} ${host}${path}`)
    for (const [host, path] of PRIVATE) assert.equal(refused(host, path, agent), true, `${agent} ${host}${path}`)
  }
})

test('people, search engines, AI search and link previews are never refused', () => {
  for (const agent of ALLOWED) for (const [host, path] of [...PUBLIC, ...PRIVATE]) assert.equal(refused(host, path, agent), false, `${agent} ${host}${path}`)
})

test('APIs, sign-in discovery and robots.txt are open to every caller', () => {
  for (const agent of [...AI, ...SCRAPERS, ...ALLOWED]) for (const [host, path] of MACHINE) assert.equal(refused(host, path, agent), false, `${agent} ${host}${path}`)
})
