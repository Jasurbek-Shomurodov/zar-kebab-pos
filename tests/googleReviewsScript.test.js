import test from 'node:test'
import assert from 'node:assert/strict'
import { parseGoogleReviewArgs, readReplies, reviewSummary } from '../scripts/google-reviews.mjs'
import { parseReportArgs } from '../scripts/maps-report.mjs'

test('google-reviews takes list, or reply with an input file', () => {
  assert.deepEqual(parseGoogleReviewArgs(['list']), { command: 'list', input: '' })
  assert.equal(parseGoogleReviewArgs(['reply', '--input=r.json']).input, 'r.json')
  assert.throws(() => parseGoogleReviewArgs(['reply']), /--input/)
  assert.throws(() => parseGoogleReviewArgs(['publish']), /list or reply/)
})

test('reviewSummary keeps the guest\'s own words and a numeric rating', () => {
  const summary = reviewSummary({
    name: 'accounts/1/locations/2/reviews/3', starRating: 'TWO', createTime: '2026-11-29T10:00:00Z',
    reviewer: { displayName: 'Selçuk' },
    comment: '(Translated by Google) The bread was stale\n\n(Original)\nEkmek bayattı',
  })
  assert.deepEqual(summary, { name: 'accounts/1/locations/2/reviews/3', author: 'Selçuk', stars: 2, date: '2026-11-29', text: 'Ekmek bayattı' })
})

test('readReplies drops rows without a review name or reply text', () => {
  assert.deepEqual(readReplies([{ name: ' a ', reply: ' Thanks ' }, { name: 'b', reply: '' }, { reply: 'x' }]), [{ name: 'a', reply: 'Thanks' }])
  assert.deepEqual(readReplies(null), [])
})

test('maps:report accepts an input file for Google too', () => {
  assert.equal(parseReportArgs(['--provider=google', '--input=g.json']).input, 'g.json')
  assert.equal(parseReportArgs(['--provider=google']).input, '')
})
