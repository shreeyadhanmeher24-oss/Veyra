import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseWorkspaceId, normalizeWorkspaces } from '../src/components/auth/workspaceState.js'

test('normalizes only public workspace identity fields and handles missing lists', () => {
  assert.deepEqual(normalizeWorkspaces([
    { id: 'workspace-1', name: ' Production ', slug: 'production', role: 'OWNER' },
    { id: '', name: 'Invalid' },
    { id: 'workspace-2', name: '  ' },
    null,
  ]), [
    { id: 'workspace-1', name: 'Production' },
  ])
  assert.deepEqual(normalizeWorkspaces(undefined), [])
})

test('retains a valid preferred workspace and chooses an actual membership when it is stale', () => {
  const memberships = [{ id: 'workspace-1', name: 'Production' }, { id: 'workspace-2', name: 'Staging' }]
  assert.equal(chooseWorkspaceId(memberships, 'workspace-2'), 'workspace-2')
  assert.equal(chooseWorkspaceId(memberships, 'removed-workspace'), 'workspace-1')
  assert.equal(chooseWorkspaceId([], 'workspace-2'), null)
})
