import { randomUUID } from 'node:crypto'
import { hashPassword as hashWithArgon2 } from '../utils/password.js'
import { ApiError } from '../utils/ApiError.js'
import { createWorkspaceWithOwnerInTransaction } from './workspaceOwnershipService.js'

function accountConflict() {
  return new ApiError(409, 'ACCOUNT_ALREADY_EXISTS', 'An account with this email already exists.')
}

function isEmailUniqueViolation(error) {
  if (error?.code !== 'P2002') return false
  const target = error.meta?.target
  const targetText = Array.isArray(target) ? target.join(',') : String(target || '')
  return /email|users_email_key/i.test(targetText)
}

function createInitialWorkspace(name) {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 35)
    .replace(/_+$/g, '') || 'workspace'

  return {
    name: `${name}'s Workspace`,
    slug: `ws_${base}_${randomUUID().replaceAll('-', '')}`,
  }
}

export async function signupUser(prisma, { name, email, password }, { passwordHasher = hashWithArgon2 } = {}) {
  const normalizedEmail = email.trim().toLowerCase()
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  })
  if (existingUser) throw accountConflict()

  // Keep expensive password hashing outside the transaction to avoid holding
  // database locks while Argon2id runs. The email is checked again in-transaction.
  const passwordHash = await passwordHasher(password)
  const initialWorkspace = createInitialWorkspace(name)

  try {
    return await prisma.$transaction(async (tx) => {
      const duplicate = await tx.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      })
      if (duplicate) throw accountConflict()

      const user = await tx.user.create({
        data: { name, email: normalizedEmail, passwordHash },
        select: { id: true, name: true, email: true, createdAt: true },
      })
      const workspace = await createWorkspaceWithOwnerInTransaction(tx, {
        userId: user.id,
        ...initialWorkspace,
      })

      return {
        user,
        workspace: {
          id: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
          createdAt: workspace.createdAt,
          role: 'OWNER',
        },
      }
    })
  } catch (error) {
    if (isEmailUniqueViolation(error)) throw accountConflict()
    throw error
  }
}
