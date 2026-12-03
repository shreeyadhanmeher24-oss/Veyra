import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addWorkspaceMember,
  changeWorkspaceMemberRole,
  createWorkspaceWithOwner,
  deleteUserAccount,
  removeWorkspaceMember,
} from '../src/services/workspaceOwnershipService.js'

function makePrisma({ users = ['user-1'], workspaces = ['workspace-1'], members = [] } = {}) {
  const state = {
    users: new Set(users),
    workspaces: new Set(workspaces),
    members: members.map((member) => ({ ...member })),
    deletedUsers: [],
    createdWorkspaces: [],
    locks: [],
  }

  const tx = {
    async $queryRaw(strings, ...values) {
      const statement = strings.join('?')
      const id = values[0]
      state.locks.push({ statement, id })
      if (statement.includes('FROM "users"')) return state.users.has(id) ? [{ id }] : []
      if (statement.includes('FROM "workspaces"')) return state.workspaces.has(id) ? [{ id }] : []
      throw new Error('Unexpected lock target')
    },
    workspaceMember: {
      async findFirst({ where }) {
        return state.members.find((member) =>
          (!where.id || member.id === where.id)
          && (!where.workspaceId || member.workspaceId === where.workspaceId)
          && (!where.userId || member.userId === where.userId)
          && (!where.role || member.role === where.role)) || null
      },
      async findMany({ where }) {
        return state.members.filter((member) => member.userId === where.userId).map(({ workspaceId }) => ({ workspaceId }))
      },
      async count({ where }) {
        return state.members.filter((member) =>
          member.workspaceId === where.workspaceId
          && member.role === where.role
          && (!where.userId || member.userId !== where.userId.not)).length
      },
      async update({ where, data }) {
        const member = state.members.find((candidate) => candidate.id === where.id)
        Object.assign(member, data)
        return { ...member }
      },
      async delete({ where }) {
        const index = state.members.findIndex((member) => member.id === where.id)
        return state.members.splice(index, 1)[0]
      },
      async create({ data }) {
        const member = { id: `member-${state.members.length + 1}`, ...data }
        state.members.push(member)
        return { ...member }
      },
    },
    user: {
      async delete({ where }) {
        state.users.delete(where.id)
        state.deletedUsers.push(where.id)
        state.members = state.members.filter((member) => member.userId !== where.id)
        return { id: where.id }
      },
    },
    workspace: {
      async create({ data }) {
        state.createdWorkspaces.push(data)
        return { id: 'workspace-new', name: data.name, slug: data.slug }
      },
    },
  }

  return { state, $transaction: (run) => run(tx) }
}

const twoOwnerMembers = [
  { id: 'member-1', workspaceId: 'workspace-1', userId: 'user-1', role: 'OWNER' },
  { id: 'member-2', workspaceId: 'workspace-1', userId: 'user-2', role: 'OWNER' },
]

test('last workspace owner cannot be removed or demoted', async () => {
  const prisma = makePrisma({ members: [twoOwnerMembers[0]] })

  await assert.rejects(removeWorkspaceMember(prisma, { workspaceId: 'workspace-1', memberId: 'member-1' }), (error) => error.code === 'LAST_WORKSPACE_OWNER')
  await assert.rejects(changeWorkspaceMemberRole(prisma, { workspaceId: 'workspace-1', memberId: 'member-1', role: 'ADMIN' }), (error) => error.code === 'LAST_WORKSPACE_OWNER')

  assert.equal(prisma.state.members[0].role, 'OWNER')
  assert.equal(prisma.state.members.length, 1)
})

test('multiple owners allow one owner to be removed or demoted', async () => {
  const prisma = makePrisma({ members: twoOwnerMembers })

  await changeWorkspaceMemberRole(prisma, { workspaceId: 'workspace-1', memberId: 'member-1', role: 'ADMIN' })
  assert.equal(prisma.state.members.find(({ id }) => id === 'member-1').role, 'ADMIN')
  assert.equal(prisma.state.members.find(({ id }) => id === 'member-2').role, 'OWNER')
  await removeWorkspaceMember(prisma, { workspaceId: 'workspace-1', memberId: 'member-1' })
  assert.equal(prisma.state.members.length, 1)
})

test('account deletion cannot remove the last owner of any workspace', async () => {
  const prisma = makePrisma({ members: [
    { id: 'member-1', workspaceId: 'workspace-1', userId: 'user-1', role: 'OWNER' },
    { id: 'member-2', workspaceId: 'workspace-2', userId: 'user-1', role: 'OWNER' },
  ], workspaces: ['workspace-1', 'workspace-2'] })

  await assert.rejects(deleteUserAccount(prisma, { userId: 'user-1' }), (error) => error.code === 'LAST_WORKSPACE_OWNER')
  assert.deepEqual(prisma.state.deletedUsers, [])
  assert.equal(prisma.state.locks[0].statement.includes('FROM "users"'), true)
  assert.deepEqual(prisma.state.locks.slice(1).map(({ id }) => id), ['workspace-1', 'workspace-2'])
})

test('account deletion succeeds when every owned workspace retains another owner', async () => {
  const prisma = makePrisma({ members: twoOwnerMembers })

  await deleteUserAccount(prisma, { userId: 'user-1' })

  assert.deepEqual(prisma.state.deletedUsers, ['user-1'])
  assert.deepEqual(prisma.state.members.map(({ userId, role }) => ({ userId, role })), [{ userId: 'user-2', role: 'OWNER' }])
})

test('workspace creation always creates its initial owner in the same transaction', async () => {
  const prisma = makePrisma()

  await createWorkspaceWithOwner(prisma, { userId: 'user-1', name: 'Veyra', slug: 'veyra' })

  assert.deepEqual(prisma.state.createdWorkspaces[0].members.create, { userId: 'user-1', role: 'OWNER' })
  assert.equal(prisma.state.locks.length, 1)
})

test('membership creation takes user and workspace locks before writing', async () => {
  const prisma = makePrisma({ users: ['user-1', 'user-2'] })

  await addWorkspaceMember(prisma, { workspaceId: 'workspace-1', userId: 'user-2', role: 'OWNER' })

  assert.deepEqual(prisma.state.locks.map(({ statement }) => statement.includes('FROM "users"') ? 'user' : 'workspace'), ['user', 'workspace'])
  assert.equal(prisma.state.members[0].role, 'OWNER')
})
