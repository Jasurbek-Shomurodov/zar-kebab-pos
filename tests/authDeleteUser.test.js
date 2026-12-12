import test from 'node:test'
import assert from 'node:assert/strict'
import { authorizeTeamMemberDeletion } from '../api/auth/delete-user.js'

const requester = {
  id: 'owner-id',
  email: 'owner@example.com',
  role: 'owner',
  status: 'active',
  feature_access: ['team'],
}

const target = {
  id: 'staff-id',
  email: 'staff@example.com',
  role: 'admin',
  status: 'active',
}

test('active owners with Team access can delete non-owner accounts', () => {
  assert.doesNotThrow(() => authorizeTeamMemberDeletion(requester, target, target.id))
})

test('team deletion rejects non-owners, inactive owners, and owners without Team access', () => {
  assert.throws(
    () => authorizeTeamMemberDeletion({ ...requester, role: 'admin' }, target, target.id),
    error => error.status === 403
  )
  assert.throws(
    () => authorizeTeamMemberDeletion({ ...requester, status: 'disabled' }, target, target.id),
    error => error.status === 403
  )
  assert.throws(
    () => authorizeTeamMemberDeletion({ ...requester, feature_access: ['dashboard'] }, target, target.id),
    error => error.status === 403
  )
})

test('team deletion protects self and every owner account', () => {
  assert.throws(
    () => authorizeTeamMemberDeletion(requester, { ...target, id: requester.id }, requester.id),
    error => error.status === 400
  )
  assert.throws(
    () => authorizeTeamMemberDeletion(requester, { ...target, role: 'owner' }, target.id),
    error => error.status === 403
  )
})

test('primary owner retains implicit Team deletion access', () => {
  const primaryOwner = {
    ...requester,
    email: 'dangerhoggish@gmail.com',
    feature_access: [],
  }
  assert.doesNotThrow(() => authorizeTeamMemberDeletion(primaryOwner, target, target.id))
})

test('bulk pending deletion cannot remove an account that was already approved', () => {
  assert.doesNotThrow(() => authorizeTeamMemberDeletion(
    requester,
    { ...target, status: 'pending' },
    target.id,
    'pending'
  ))
  assert.throws(
    () => authorizeTeamMemberDeletion(requester, target, target.id, 'pending'),
    error => error.status === 409
  )
})

test('batch deletion only accepts pending requests with valid, bounded IDs', async () => {
  const { parseDeleteTargets, MAX_BATCH_SIZE } = await import('../api/auth/delete-user.js')
  const id = '11111111-1111-4111-8111-111111111111'
  assert.deepEqual(parseDeleteTargets({ userIds: [id, id], expectedStatus: 'pending' }), {
    isBatch: true, targetIds: [id], expectedStatus: 'pending',
  })
  assert.throws(() => parseDeleteTargets({ userIds: [id] }), error => error.status === 400)
  assert.throws(() => parseDeleteTargets({ userIds: [], expectedStatus: 'pending' }), error => error.status === 400)
  assert.throws(() => parseDeleteTargets({ userIds: ['nope'], expectedStatus: 'pending' }), error => error.status === 400)
  const tooMany = Array.from({ length: MAX_BATCH_SIZE + 1 }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`)
  assert.throws(() => parseDeleteTargets({ userIds: tooMany, expectedStatus: 'pending' }), error => error.status === 400)
  assert.equal(parseDeleteTargets({ userId: id }).isBatch, false)
})

test('batch deletion deletes pending accounts in parallel and reports each outcome', async () => {
  const { deleteTeamMembers } = await import('../api/auth/delete-user.js')
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  const profiles = [
    requester,
    ...ids.slice(0, 5).map(id => ({ id, email: `${id}@x.com`, role: 'guest', status: 'pending' })),
    { id: 'f', email: 'f@x.com', role: 'guest', status: 'active' },
  ]
  let inFlight = 0
  let maxInFlight = 0
  const deleted = []
  const supabase = {
    auth: {
      admin: {
        async deleteUser(id) {
          inFlight += 1
          maxInFlight = Math.max(maxInFlight, inFlight)
          await new Promise(resolve => setTimeout(resolve, 5))
          inFlight -= 1
          if (id === 'e') return { error: { message: 'boom', status: 500 } }
          deleted.push(id)
          return { error: null }
        },
      },
    },
  }
  const results = await deleteTeamMembers(supabase, requester, profiles, ids, 'pending')
  assert.ok(maxInFlight > 1, 'deletes run concurrently')
  assert.ok(maxInFlight <= 5, 'concurrency stays bounded')
  assert.deepEqual(deleted.sort(), ['a', 'b', 'c', 'd'])
  const byId = Object.fromEntries(results.map(result => [result.userId, result]))
  assert.equal(byId.e.ok, false)
  assert.equal(byId.f.ok, false, 'an approved account is never removed by the bulk action')
  assert.equal(byId.f.status, 409)
  assert.equal(byId.g.ok, true, 'an account already gone counts as removed on retry')
  assert.equal(byId.g.alreadyDeleted, true)
})
