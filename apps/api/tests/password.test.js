import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hashPassword, verifyPassword } from '../src/utils/password.js'

test('hashPassword creates a non-plaintext Argon2id hash', async () => {
  const password = 'A private test password 42!'
  const passwordHash = await hashPassword(password)

  assert.notEqual(passwordHash, password)
  assert.match(passwordHash, /^\$argon2id\$/)
})

test('hashPassword uses a unique salt for each hash', async () => {
  const password = 'A private test password 42!'
  const [firstHash, secondHash] = await Promise.all([
    hashPassword(password),
    hashPassword(password),
  ])

  assert.notEqual(firstHash, secondHash)
})

test('verifyPassword accepts the matching password', async () => {
  const passwordHash = await hashPassword('Correct horse battery staple 42!')

  assert.equal(await verifyPassword('Correct horse battery staple 42!', passwordHash), true)
})

test('verifyPassword rejects a non-matching password', async () => {
  const passwordHash = await hashPassword('Correct horse battery staple 42!')

  assert.equal(await verifyPassword('Incorrect password', passwordHash), false)
})

test('password utility handles invalid and empty inputs safely', async () => {
  await assert.rejects(hashPassword(''), TypeError)
  await assert.rejects(hashPassword(null), TypeError)
  await assert.rejects(hashPassword(42), TypeError)
  await assert.rejects(hashPassword('x'.repeat(1025)), TypeError)

  assert.equal(await verifyPassword('', '$argon2id$malformed'), false)
  assert.equal(await verifyPassword(null, '$argon2id$malformed'), false)
  assert.equal(await verifyPassword('password', null), false)
})

test('verifyPassword rejects malformed hashes without throwing', async () => {
  assert.equal(await verifyPassword('A private test password 42!', ''), false)
  assert.equal(await verifyPassword('A private test password 42!', '$argon2id$malformed'), false)
  assert.equal(await verifyPassword('A private test password 42!', '$argon2i$malformed'), false)
})
