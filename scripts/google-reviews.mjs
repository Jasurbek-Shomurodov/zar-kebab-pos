#!/usr/bin/env node
// Google Maps review replies for the daily maps task (docs/agent/maps-sync.md "Review replies").
// The task (Claude) writes each reply in the house style; this script only lists and posts.
//
//   npm run maps:google-reviews -- list                        unanswered reviews as JSON (read only)
//   npm run maps:google-reviews -- reply --input=replies.json  post [{ "name": "accounts/…/reviews/…", "reply": "…" }]
//
// Needs the GOOGLE_BUSINESS_* variables in .env.local. A failed post is reported and the rest continue.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from './maps-menu-sync.mjs'
import { getGoogleAccessToken, getGoogleBusinessConfig, listReviewsForReply, publishReviewReply } from '../api/google-reviews/_lib/googleBusiness.js'
import { numericRating, originalReviewText } from '../api/google-reviews/_lib/replyGenerator.js'

export function parseGoogleReviewArgs(argv) {
  const [command, ...rest] = argv
  if (!['list', 'reply'].includes(command)) throw new Error('Command must be list or reply')
  const args = { command, input: '' }
  for (const arg of rest) {
    if (arg.startsWith('--input=')) args.input = arg.slice('--input='.length).trim()
    else throw new Error(`Unknown argument ${arg}`)
  }
  if (command === 'reply' && !args.input) throw new Error('reply needs --input=<file.json>')
  return args
}

// One unanswered review in the shape the task and maps:report use.
export function reviewSummary(review) {
  return {
    name: review.name,
    author: String(review.reviewer?.displayName || '').trim() || 'Гость',
    stars: numericRating(review.starRating),
    date: String(review.createTime || '').slice(0, 10),
    text: originalReviewText(review.comment || ''),
  }
}

// Replies to post: each needs a review resource name and a non-empty reply.
export function readReplies(json) {
  const rows = Array.isArray(json) ? json : []
  return rows.filter(row => String(row?.name || '').trim() && String(row?.reply || '').trim())
    .map(row => ({ name: String(row.name).trim(), reply: String(row.reply).trim() }))
}

async function main() {
  const args = parseGoogleReviewArgs(process.argv.slice(2))
  loadEnv()
  const config = getGoogleBusinessConfig()
  const token = await getGoogleAccessToken(config)
  if (args.command === 'list') {
    const { reviews } = await listReviewsForReply(config, token, { limit: 50 })
    console.log(JSON.stringify(reviews.map(reviewSummary), null, 2))
    return
  }
  const replies = readReplies(JSON.parse(readFileSync(resolve(process.cwd(), args.input), 'utf8')))
  let failed = 0
  for (const { name, reply } of replies) {
    try {
      await publishReviewReply(name, reply, token)
      console.log(`Posted: ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAILED: ${name} (${error.message})`)
    }
  }
  console.log(`${replies.length - failed} of ${replies.length} replies posted.`)
  if (failed) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`Google reviews failed: ${error.message}`)
    process.exitCode = 1
  })
}
