import { selection, type Bot, type Selection, type Snapshot } from './ownership.ts'
import type { OrcaWorkerApi } from 'orca/worker'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const cli = '/Applications/Orca.app/Contents/Resources/bin/orca'
const helper = fileURLToPath(new URL('./browse.py', import.meta.url))
type Request = { token?: string; workspaceId?: string; op?: string; bot?: string; root?: string; path?: unknown }
type GitStatus = 'A' | 'U' | 'M'
const gitStatusPriority: Record<GitStatus, number> = { U: 1, M: 2, A: 3 }

export async function command(args: string[], signal?: AbortSignal) {
  const { stdout } = await run(cli, args, {
    signal,
    timeout: 9000,
    maxBuffer: 16 * 1024 * 1024,
  })
  const data = JSON.parse(stdout)
  if (!data.ok) {
    const error = Error((data.error && data.error.code) || 'Orca CLI') as Error & {
      code?: string
    }
    error.code = data.error?.code
    throw error
  }
  return data.result
}

export async function snapshot(): Promise<Snapshot> {
  const [result, projects] = await Promise.all([
    command(['worktree', 'ps', '--limit', '1000', '--environment', 'local', '--json']),
    command(['project', 'setups', '--environment', 'local', '--json']),
  ])
  if (result.truncated || projects.truncated) throw Error('Incomplete workspace list')
  return {
    setups: projects.setups,
    worktrees: result.worktrees.map(
      ({ hostId, worktreeId, workspaceKind, path, repoId, repo, botHome,
         isMainWorktree, isArchived }: Snapshot['worktrees'][number]) => ({
        hostId, worktreeId, workspaceKind, path, repoId, repo, botHome,
        isMainWorktree, isArchived,
      }),
    ),
  }
}

// bot list omits projectId and folderWorkspaceId. Project only these fields
// and the Bot ID from the active local profile, never chat or launch data.
export async function bots(): Promise<Bot[]> {
  const dir = resolve(homedir(), 'Library/Application Support/Orca')
  const { activeProfileId } = JSON.parse(
    await readFile(resolve(dir, 'orca-profile-index.json'), 'utf8'),
  )
  if (typeof activeProfileId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(activeProfileId))
    throw Error('Unknown profile')
  const db = resolve(dir, 'profiles', activeProfileId, 'profile-state.db')
  const sql = `SELECT json_extract(b.value,'$.id') AS id,
    json_extract(b.value,'$.folderWorkspaceId') AS folderWorkspaceId,
    json_extract(b.value,'$.projectId') AS projectId
    FROM profile_state_documents d, json_each(d.payload) b
    WHERE d.domain IN ('bots','botsNewerAgents')
      AND json_extract(b.value,'$.hostId')='local'`
  const { stdout } = await run('/usr/bin/sqlite3',
    ['-init', '/dev/null', '-readonly', '-json', db, sql], { timeout: 3000 })
  return JSON.parse(stdout.trim() || '[]')
}

async function readGitStatus(root: string): Promise<Map<string, GitStatus>> {
  const statuses = new Map<string, GitStatus>()
  try {
    const { stdout } = await run('/usr/bin/git', [
      '--no-optional-locks',
      '-c', 'core.fsmonitor=false',
      '-c', 'core.untrackedCache=false',
      '-c', 'core.quotepath=false',
      '-C', root,
      'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.',
    ], { timeout: 8000, maxBuffer: 32 * 1024 * 1024 })
    const records = stdout.split('\0')
    for (let index = 0; index < records.length; index++) {
      const record = records[index]
      if (!record || record.length < 4) continue
      const code = record.slice(0, 2)
      const path = record.slice(3)
      if (code === '??') statuses.set(path, 'U')
      else if (code.includes('A')) statuses.set(path, 'A')
      else if (/[MRTC]/.test(code)) statuses.set(path, 'M')
      // Porcelain -z includes a second NUL-delimited path for renames/copies.
      if (/[RC]/.test(code)) index++
    }
  } catch {
    // Non-Git projects and status failures keep the file tree usable without markers.
  }
  return statuses
}

export default function activate(orca: OrcaWorkerApi) {
  register(orca, async workspaceId => {
    const [state, roster] = await Promise.all([snapshot(), bots()])
    const context = await orca.host.call('workspace.readContext')
    if (!workspaceId || context?.workspaceId !== workspaceId) return { bot: '', roots: [] }
    const selected = selection(state, roster, workspaceId)
    const home = state.worktrees.find(w => w.worktreeId === workspaceId && w.botHome &&
      !w.isArchived && w.hostId === 'local' && w.workspaceKind === 'folder-workspace')?.path
    return { ...selected, home }
  })
}

type State = Selection & { home?: string }
type View = { token: string; workspaceId: string; bot: string; root: string; label: string; text: string }

async function prepare(home: string, signal?: AbortSignal) {
  const { stdout } = await run('/usr/bin/python3', ['-I', helper, home, '', 'marker'],
    { signal, timeout: 3000 })
  const result = JSON.parse(stdout)
  if (result.error || result.name !== '文件预览.orcabotview' || !result.token)
    throw Error('Invalid Bot preview marker')
  return result as { name: string; token: string }
}

export function register(
  orca: OrcaWorkerApi,
  current: (workspaceId: string) => Promise<State>,
  marker = prepare,
  open = command,
) {
  let view: View | undefined
  let generation = 0
  let active = ''
  function clear() {
    generation++
    view = undefined
    orca.panels.post('previewChanged', null)
  }
  orca.events.on('workspace.changed', ({ context }) => {
    const id = context?.workspaceId || ''
    if (active !== id) clear()
    active = id
  })
  orca.panels.handle('browse', async (input, context) => {
    const signal = context?.signal
    if (signal?.aborted) return { stale: true }
    const { op, bot, root, path, workspaceId, token } = (input || {}) as Request
    if (op === 'display') {
      const item = view
      if (!item || !workspaceId || workspaceId !== item.workspaceId || item.token !== token ||
          context.panel.surface !== 'editor' || context.panel.contributionId !== 'preview')
        return { stale: true }
      const now = await current(workspaceId)
      if (signal?.aborted || view !== item || item.bot !== now.bot ||
          !now.roots.some(r => r.id === item.root)) return { stale: true }
      return { label: item.label, text: item.text }
    }
    if (context?.panel && context.panel.surface !== 'panel') return { stale: true }
    if (op === 'preview') clear()
    const turn = generation
    let state: State
    try {
      // Recompute the current Bot on every request; a stale panel can never browse.
      state = await current(workspaceId || '')
    } catch {
      return { error: '无法读取当前 Bot，请确认本机 Orca 正在运行后重试。' }
    }
    try {
      if (op === 'roots')
        return {
          bot: state.bot,
          roots: state.roots.map(({ id, project, name }) => ({
            id,
            project,
            name,
          })),
        }
      const target = state.roots.find((r) => r.id === root)
      if (signal?.aborted || !target || bot !== state.bot) return { stale: true }
      if (op === 'tree') {
        // One pass over the whole project, no name filtering of any kind.
        const { stdout } = await run(
          '/usr/bin/python3',
          ['-I', helper, target.path, '', 'tree'],
          { timeout: 20000, maxBuffer: 32 * 1024 * 1024 },
        )
        const result = JSON.parse(stdout)
        if (result.error) return { error: result.error }
        const status = await readGitStatus(target.path)
        const folderStatuses = new Map<string, GitStatus>()
        let rootStatus: GitStatus | undefined
        for (const row of (result.rows || []) as { path: string; folder: boolean }[]) {
          if (row.folder) continue
          const fileStatus = status.get(row.path)
          if (!fileStatus) continue
          if (!rootStatus || gitStatusPriority[fileStatus] > gitStatusPriority[rootStatus])
            rootStatus = fileStatus
          let separator = row.path.lastIndexOf('/')
          while (separator >= 0) {
            const parent = row.path.slice(0, separator)
            const previous = folderStatuses.get(parent)
            if (!previous || gitStatusPriority[fileStatus] > gitStatusPriority[previous])
              folderStatuses.set(parent, fileStatus)
            separator = parent.lastIndexOf('/')
          }
        }
        const rows = (result.rows || []).map((row: { path: string; folder: boolean }) => {
          const gitStatus = row.folder ? folderStatuses.get(row.path) : status.get(row.path)
          return gitStatus ? { ...row, gitStatus } : row
        })
        return { rows, ...(rootStatus ? { rootStatus } : {}) }
      }
      if (op !== 'preview' || typeof path !== 'string')
        return { error: '请求不完整，请重新打开面板。' }
      const { stdout } = await run(
        '/usr/bin/python3',
        ['-I', helper, target.path, path, 'preview'],
        { signal, timeout: 10000, maxBuffer: 1024 * 1024 },
      )
      const result = JSON.parse(stdout)
      if (result.error) return { error: result.error }
      if (turn !== generation || signal?.aborted) return { stale: true }
      if (!workspaceId || !state.home || !bot || !root)
        return { error: '无法定位当前 Bot 主目录。' }
      const slot = await marker(state.home, signal)
      // Verify the same Bot, home and project immediately before revealing the tab.
      const latest = await current(workspaceId || '')
      if (turn !== generation || signal?.aborted || latest.bot !== bot || latest.home !== state.home ||
          !latest.roots.some(r => r.id === root && r.path === target.path))
        return { stale: true }
      const item = { token: slot.token, workspaceId, bot, root,
        label: target.name + ' / ' + path, text: result.text }
      view = item
      try {
        // The only file Orca opens belongs to the Bot, never to the project.
        const answer = await open(['file', 'open', '--path', slot.name, '--worktree',
          workspaceId, '--focus', '--environment', 'local', '--json'], signal)
        if (!answer.opened || answer.worktree !== workspaceId) throw Error('Tab unavailable')
        if (view !== item || signal?.aborted) return { stale: true }
        orca.panels.post('previewChanged', null)
        return { opened: true }
      } catch (error) {
        if (view === item) clear()
        throw error
      }
    } catch (error) {
      if (signal?.aborted) return { stale: true }
      return { error: op === 'preview' ? '无法打开预览，请检查 Bot 主目录及预览占位文件。' : '读取项目文件失败，请重试。' }
    }
  })
}
