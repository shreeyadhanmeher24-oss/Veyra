const SELECTED_WORKSPACE_STORAGE_KEY = 'veyra-selected-workspace-id'

export function normalizeWorkspaces(workspaces) {
  if (!Array.isArray(workspaces)) return []
  return workspaces.filter((workspace) => (
    workspace
    && typeof workspace.id === 'string'
    && workspace.id.length > 0
    && typeof workspace.name === 'string'
    && workspace.name.trim().length > 0
  )).map(({ id, name }) => ({ id, name: name.trim() }))
}

export function chooseWorkspaceId(workspaces, preferredId) {
  if (!Array.isArray(workspaces) || workspaces.length === 0) return null
  return workspaces.some(({ id }) => id === preferredId) ? preferredId : workspaces[0].id
}

export function readSelectedWorkspaceId() {
  try {
    return window.localStorage.getItem(SELECTED_WORKSPACE_STORAGE_KEY)
  } catch {
    return null
  }
}

export function storeSelectedWorkspaceId(workspaceId) {
  try {
    if (workspaceId) window.localStorage.setItem(SELECTED_WORKSPACE_STORAGE_KEY, workspaceId)
    else window.localStorage.removeItem(SELECTED_WORKSPACE_STORAGE_KEY)
  } catch {
    // Workspace selection still works for the current session when storage is unavailable.
  }
}
