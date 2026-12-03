import { ApiError } from '../utils/ApiError.js'

export const WORKSPACE_ROLES = Object.freeze(['OWNER', 'ADMIN', 'MEMBER'])

function notFound(entity) {
  return new ApiError(404, `${entity.toUpperCase()}_NOT_FOUND`, `${entity} was not found.`)
}

function ownershipConflict(message = 'An active workspace must retain at least one owner.') {
  return new ApiError(409, 'LAST_WORKSPACE_OWNER', message)
}

async function lockUser(tx, userId) {
  const rows = await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`
  if (rows.length === 0) throw notFound('user')
}

async function lockWorkspace(tx, workspaceId) {
  const rows = await tx.$queryRaw`SELECT "id" FROM "workspaces" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`
  if (rows.length === 0) throw notFound('workspace')
}

async function lockMemberAndWorkspace(tx, workspaceId, memberId) {
  const found = await tx.workspaceMember.findFirst({
    where: { id: memberId, workspaceId },
    select: { id: true, userId: true },
  })
  if (!found) throw notFound('workspace member')

  // All ownership mutations lock in user -> workspace order. Account deletion
  // uses the same order, preventing concurrent membership changes from
  // escaping its owner checks.
  await lockUser(tx, found.userId)
  await lockWorkspace(tx, workspaceId)

  const member = await tx.workspaceMember.findFirst({
    where: { id: memberId, workspaceId },
  })
  if (!member) throw notFound('workspace member')
  return member
}

export async function createWorkspaceWithOwnerInTransaction(tx, { userId, name, slug }) {
  await lockUser(tx, userId)
  return tx.workspace.create({
    data: {
      name,
      slug,
      members: { create: { userId, role: 'OWNER' } },
    },
  })
}

export function createWorkspaceWithOwner(prisma, input) {
  return prisma.$transaction((tx) => createWorkspaceWithOwnerInTransaction(tx, input))
}

export function addWorkspaceMember(prisma, { workspaceId, userId, role = 'MEMBER' }) {
  if (!WORKSPACE_ROLES.includes(role)) {
    throw new ApiError(400, 'INVALID_WORKSPACE_ROLE', 'Workspace role is invalid.')
  }

  return prisma.$transaction(async (tx) => {
    await lockUser(tx, userId)
    await lockWorkspace(tx, workspaceId)
    return tx.workspaceMember.create({ data: { workspaceId, userId, role } })
  })
}

export function changeWorkspaceMemberRole(prisma, { workspaceId, memberId, role }) {
  if (!WORKSPACE_ROLES.includes(role)) {
    throw new ApiError(400, 'INVALID_WORKSPACE_ROLE', 'Workspace role is invalid.')
  }

  return prisma.$transaction(async (tx) => {
    const member = await lockMemberAndWorkspace(tx, workspaceId, memberId)
    if (member.role === 'OWNER' && role !== 'OWNER') {
      const ownerCount = await tx.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } })
      if (ownerCount <= 1) throw ownershipConflict('The last workspace owner cannot be demoted.')
    }
    if (member.role === role) return member
    return tx.workspaceMember.update({ where: { id: memberId }, data: { role } })
  })
}

export function removeWorkspaceMember(prisma, { workspaceId, memberId }) {
  return prisma.$transaction(async (tx) => {
    const member = await lockMemberAndWorkspace(tx, workspaceId, memberId)
    if (member.role === 'OWNER') {
      const ownerCount = await tx.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } })
      if (ownerCount <= 1) throw ownershipConflict('The last workspace owner cannot be removed.')
    }
    return tx.workspaceMember.delete({ where: { id: memberId } })
  })
}

export function deleteUserAccount(prisma, { userId }) {
  return prisma.$transaction(async (tx) => {
    await lockUser(tx, userId)

    const memberships = await tx.workspaceMember.findMany({
      where: { userId },
      select: { workspaceId: true },
    })
    const workspaceIds = [...new Set(memberships.map(({ workspaceId }) => workspaceId))].sort()
    for (const workspaceId of workspaceIds) await lockWorkspace(tx, workspaceId)

    for (const workspaceId of workspaceIds) {
      const owned = await tx.workspaceMember.findFirst({
        where: { userId, workspaceId, role: 'OWNER' },
        select: { id: true },
      })
      if (!owned) continue

      const otherOwnerCount = await tx.workspaceMember.count({
        where: { workspaceId, role: 'OWNER', userId: { not: userId } },
      })
      if (otherOwnerCount === 0) {
        throw ownershipConflict('This account owns the last owner membership in a workspace and cannot be deleted.')
      }
    }

    return tx.user.delete({ where: { id: userId } })
  })
}
