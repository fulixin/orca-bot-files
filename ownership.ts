import { basename, resolve } from 'node:path'
import { homedir } from 'node:os'

export type Bot = { id: string; folderWorkspaceId: string; projectId?: string | null }
export type Root = {
  id: string
  path: string
  group: string
  project: string
  name: string
}
export type Selection = { bot: string; roots: Root[] }
export type Snapshot = {
  setups: {
    hostId: string
    projectId: string
    repoId: string
    setupState: string
    path: string
  }[]
  worktrees: {
    hostId: string
    worktreeId?: string
    workspaceKind?: string
    path?: string
    repoId?: string
    repo?: string
    botHome?: boolean
    isMainWorktree?: boolean
    isArchived?: boolean
  }[]
}

const EMPTY: Selection = { bot: '', roots: [] }

export function selection(snapshot: Snapshot, bots: Bot[], workspaceId: string): Selection {
  if (!workspaceId?.startsWith('folder:')) return EMPTY
  const homes = snapshot.worktrees.filter(
    w => w.worktreeId === workspaceId && w.hostId === 'local' &&
      w.workspaceKind === 'folder-workspace' && w.botHome === true && !w.isArchived,
  )
  if (homes.length !== 1) return EMPTY
  const matches = bots.filter(b => b.folderWorkspaceId && 'folder:' + b.folderWorkspaceId === workspaceId)
  if (matches.length !== 1 || !matches[0].id) return EMPTY
  const { id: bot, projectId } = matches[0]
  if (bots.filter(b => b.id === bot).length !== 1) return EMPTY
  const roots: Root[] = []
  // A Bot may own unrelated worker worktrees, even when it has no project.
  if (projectId) {
    for (const setup of snapshot.setups) {
      if (setup.projectId !== projectId || setup.hostId !== 'local' ||
          setup.setupState !== 'ready' || !setup.repoId) continue
      const path = setup.path
      if (!path || !path.startsWith('/') || resolve(path) !== path ||
          path === '/' || path === homedir() || /^\/Users(?:\/[^/]+)?$/i.test(path) ||
          path.includes('/.')) continue
      const rows = snapshot.worktrees.filter(
        w => w.hostId === 'local' && w.path === path && !w.isArchived,
      )
      const w = rows[0]
      if (rows.length !== 1 || !w.isMainWorktree || w.botHome ||
          w.workspaceKind !== 'git' || w.repoId !== setup.repoId || !w.repo) continue
      if (roots.some(r => r.path === path)) continue
      roots.push({
        id: 'path:' + path, path, group: setup.repoId, project: w.repo, name: basename(path),
      })
    }
  }
  roots.sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name))
  return { bot, roots }
}
