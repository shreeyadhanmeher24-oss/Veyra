import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { signupUser } from '../src/services/signupService.js'

const quietRequestLogger = (_req, _res, next) => next()
const payload = {
  name: '  Ada Lovelace  ',
  email: '  ADA.LOVELACE@EXAMPLE.COM  ',
  password: 'a secure password 123',
}

function makePrisma({ users = [], failWorkspace = false, uniqueViolationOnCreate = false } = {}) {
  let state = {
    users: users.map((user) => ({ ...user })),
    workspaces: [],
    members: [],
  }

  function makeTransactionClient(draft) {
    return {
      async $queryRaw(strings, ...values) {
        const statement = strings.join('?')
        if (statement.includes('FROM "users"')) {
          const user = draft.users.find(({ id }) => id === values[0])
          return user ? [{ id: user.id }] : []
        }
        throw new Error('Unexpected row lock query')
      },
      user: {
        async findUnique({ where }) {
          return draft.users.find((user) => user.email === where.email) || null
        },
        async create({ data, select }) {
          if (uniqueViolationOnCreate || draft.users.some((user) => user.email === data.email)) {
            const error = new Error('Database unique constraint detail')
            error.code = 'P2002'
            error.meta = { target: ['email'] }
            throw error
          }
          const user = {
            id: `user-${draft.users.length + 1}`,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            ...data,
          }
          draft.users.push(user)
          return Object.fromEntries(Object.keys(select).map((key) => [key, user[key]]))
        },
      },
      workspace: {
        async create({ data }) {
          if (failWorkspace) throw new Error('Workspace insert failed internally')
          const workspace = {
            id: `workspace-${draft.workspaces.length + 1}`,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            name: data.name,
            slug: data.slug,
          }
          draft.workspaces.push(workspace)
          draft.members.push({
            id: `member-${draft.members.length + 1}`,
            workspaceId: workspace.id,
            userId: data.members.create.userId,
            role: data.members.create.role,
          })
          return workspace
        },
      },
    }
  }

  return {
    get state() { return state },
    user: {
      async findUnique({ where }) {
        return state.users.find((user) => user.email === where.email) || null
      },
    },
    async $transaction(run) {
      const draft = structuredClone(state)
      const result = await run(makeTransactionClient(draft))
      state = draft
      return result
    },
  }
}

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  try {
    await run(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

async function postSignup(body, { prisma = makePrisma(), passwordHasher = async () => '$argon2id$test-hash' } = {}) {
  const app = createApp({
    getPrismaClient: async () => prisma,
    passwordHasher,
    requestLogger: quietRequestLogger,
  })
  let result
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    result = { status: response.status, body: await response.json(), prisma }
  })
  return result
}

test('signup endpoint creates an account and initial workspace', async () => {
  const result = await postSignup(payload)

  assert.equal(result.status, 201)
  assert.equal(result.body.user.name, 'Ada Lovelace')
  assert.equal(result.body.workspace.name, "Ada Lovelace's Workspace")
  assert.match(result.body.workspace.slug, /^ws_ada_lovelace_[a-f0-9]{32}$/)
})

test('signup normalizes email before persistence and response', async () => {
  const result = await postSignup(payload)

  assert.equal(result.prisma.state.users[0].email, 'ada.lovelace@example.com')
  assert.equal(result.body.user.email, 'ada.lovelace@example.com')
})

test('signup hashes the password before storing it', async () => {
  const prisma = makePrisma()
  const events = []
  const passwordHasher = async (password) => {
    events.push(['hash', password])
    return '$argon2id$encoded-hash'
  }
  const originalCreate = prisma.$transaction
  prisma.$transaction = (run) => originalCreate.call(prisma, (tx) => {
    const originalUserCreate = tx.user.create
    tx.user.create = async (args) => {
      events.push(['create', args.data.passwordHash])
      return originalUserCreate(args)
    }
    return run(tx)
  })

  await signupUser(prisma, { name: 'Ada Lovelace', email: 'ada@example.com', password: payload.password }, { passwordHasher })

  assert.deepEqual(events, [
    ['hash', payload.password],
    ['create', '$argon2id$encoded-hash'],
  ])
  assert.equal(prisma.state.users[0].passwordHash, '$argon2id$encoded-hash')
  assert.notEqual(prisma.state.users[0].passwordHash, payload.password)
})

test('signup assigns OWNER membership in the initial workspace', async () => {
  const result = await postSignup(payload)
  const [member] = result.prisma.state.members

  assert.equal(member.role, 'OWNER')
  assert.equal(member.userId, result.prisma.state.users[0].id)
  assert.equal(member.workspaceId, result.prisma.state.workspaces[0].id)
})

test('signup returns a safe consistent conflict for an existing email', async () => {
  const prisma = makePrisma({ users: [{ id: 'user-existing', email: 'ada.lovelace@example.com' }] })
  const result = await postSignup(payload, { prisma })

  assert.equal(result.status, 409)
  assert.equal(result.body.error.code, 'ACCOUNT_ALREADY_EXISTS')
  assert.deepEqual(prisma.state.workspaces, [])
})

test('signup maps a concurrent email unique-constraint race safely', async () => {
  const prisma = makePrisma({ uniqueViolationOnCreate: true })
  const result = await postSignup(payload, { prisma })

  assert.equal(result.status, 409)
  assert.equal(result.body.error.code, 'ACCOUNT_ALREADY_EXISTS')
  assert.equal(JSON.stringify(result.body).includes('Database unique constraint'), false)
})

test('signup rejects invalid email using the standard validation response', async () => {
  const result = await postSignup({ ...payload, email: 'not-an-email' })

  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'VALIDATION_ERROR')
  assert.ok(result.body.error.details.some(({ path }) => path === 'email'))
})

test('signup rejects missing, empty, and overlong names', async () => {
  for (const body of [
    { email: payload.email, password: payload.password },
    { ...payload, name: '   ' },
    { ...payload, name: 'n'.repeat(101) },
  ]) {
    const result = await postSignup(body)
    assert.equal(result.status, 400)
    assert.equal(result.body.error.code, 'VALIDATION_ERROR')
    assert.ok(result.body.error.details.some(({ path }) => path === 'name'))
  }
})

test('signup rejects passwords outside the allowed length range', async () => {
  for (const password of ['short', 'p'.repeat(257)]) {
    const result = await postSignup({ ...payload, password })
    assert.equal(result.status, 400)
    assert.equal(result.body.error.code, 'VALIDATION_ERROR')
    assert.ok(result.body.error.details.some(({ path }) => path === 'password'))
  }
})

test('signup rolls back user and workspace if initial workspace creation fails', async () => {
  const prisma = makePrisma({ failWorkspace: true })

  await assert.rejects(
    signupUser(prisma, { name: 'Ada Lovelace', email: 'ada@example.com', password: payload.password }, {
      passwordHasher: async () => '$argon2id$encoded-hash',
    }),
  )
  assert.deepEqual(prisma.state.users, [])
  assert.deepEqual(prisma.state.workspaces, [])
  assert.deepEqual(prisma.state.members, [])
})

test('signup response never includes passwordHash', async () => {
  const result = await postSignup(payload)

  assert.equal(result.status, 201)
  assert.equal(Object.hasOwn(result.body.user, 'passwordHash'), false)
  assert.equal(JSON.stringify(result.body).includes('$argon2id$test-hash'), false)
})
