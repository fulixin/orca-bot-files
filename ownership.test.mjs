import { assert, test } from 'orca/testing'
import { selection } from './ownership.ts'
import { register } from './worker.ts'
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'

const home = {
  hostId: 'local', worktreeId: 'folder:home-a', workspaceKind: 'folder-workspace',
  botHome: true, isActive: false,
}
const other = { ...home, worktreeId: 'folder:home-b', isActive: true }
const bots = [
  { id: 'a', folderWorkspaceId: 'home-a', projectId: 'git:org/repo' },
  { id: 'b', folderWorkspaceId: 'home-b', projectId: null },
]
const main = (path, extra = {}) => ({
  hostId: 'local', workspaceKind: 'git', isMainWorktree: true,
  path, repoId: 'repo-id', repo: 'repo', ...extra,
})
const setup = (path, extra = {}) => ({
  hostId: 'local', setupState: 'ready', projectId: bots[0].projectId,
  path, repoId: 'repo-id', ...extra,
})
const snap = (path = '/p/one') => ({
  worktrees: [home, other, main(path)], setups: [setup(path)],
})

test('event workspace selects a unique local Bot home, independent of isActive', () => {
  assert.equal(selection(snap(), bots, home.worktreeId).bot, 'a')
  assert.equal(selection(snap(), bots, other.worktreeId).bot, 'b')
  for (const id of ['', undefined, 'missing', 'folder:unknown'])
    assert.equal(selection(snap(), bots, id).bot, '')
  for (const extra of [{ isArchived: true }, { botHome: false }, { hostId: 'remote' },
    { workspaceKind: 'git' }])
    assert.equal(selection({ ...snap(), worktrees: [{ ...home, ...extra }] }, bots, home.worktreeId).bot, '')
  assert.equal(selection(snap(), [...bots, bots[0]], home.worktreeId).bot, '')
  assert.equal(selection({ ...snap(), worktrees: [home, home] }, bots, home.worktreeId).bot, '')
})

test('projectId selects only its ready local main root, never an owned child', () => {
  const data = snap()
  data.worktrees.push(main('/p/worker', {
    isMainWorktree: false, botOwner: { botId: 'b', installationId: 'local' },
    parent: { selector: other.worktreeId },
  }))
  assert.deepEqual(selection(data, bots, other.worktreeId), { bot: 'b', roots: [] })
  assert.deepEqual(selection(data, bots, home.worktreeId).roots, [
    { id: 'path:/p/one', path: '/p/one', group: 'repo-id', project: 'repo', name: 'one' },
  ])
  for (const extra of [{ projectId: 'other' }, { hostId: 'remote' }, { repoId: 'wrong' },
    { path: '/p/worker' }, { setupState: 'not-set-up' }])
    assert.deepEqual(selection({ ...data, setups: [setup('/p/one', extra)] }, bots, home.worktreeId).roots, [])
  for (const extra of [{ isArchived: true }, { isMainWorktree: false }, { hostId: 'remote' }])
    assert.deepEqual(selection({ ...data, worktrees: [home, main('/p/one', extra)] }, bots, home.worktreeId).roots, [])
})

test('unsafe, ambiguous or hidden paths never become roots', () => {
  for (const path of [homedir(), '/Users/test', '/p/.hidden', '/p/./weird', 'relative/x', '/'])
    assert.deepEqual(selection(snap(path), bots, home.worktreeId).roots, [])
  const data = snap()
  data.worktrees.push(main('/p/one'))
  assert.deepEqual(selection(data, bots, home.worktreeId).roots, [])
})

test('worker forwards workspace identity and re-evaluates stale requests', async () => {
  let call
  const data = snap()
  register(
    { events: { on() {} }, panels: { post() {}, handle: (_, f) => (call = f) } },
    async id => selection(data, bots, id),
  )
  const request = { workspaceId: home.worktreeId, bot: 'a', root: 'path:/p/one' }
  assert.deepEqual(await call({ ...request, op: 'roots' }), {
    bot: 'a', roots: [{ id: 'path:/p/one', project: 'repo', name: 'one' }],
  })
  assert.deepEqual(await call({ ...request, op: 'roots', workspaceId: other.worktreeId }),
    { bot: 'b', roots: [] })
  for (const op of ['preview', 'tree']) {
    for (const change of [{ bot: 'b' }, { root: 'path:/other' }, { workspaceId: other.worktreeId }])
      assert.deepEqual(await call({ ...request, ...change, op }), { stale: true })
  }
  data.setups = []
  assert.deepEqual(await call({ ...request, op: 'tree' }), { stale: true })
  // a failing snapshot is an error, never an empty-but-browsable list
  register(
    { events: { on() {} }, panels: { post() {}, handle: (_, f) => (call = f) } },
    async () => {
      throw Error('cli down')
    },
  )
  assert.ok((await call({ op: 'roots' })).error)
})

test('tree lists everything and preview returns only validated text', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bot-open-')))
  try {
    mkdirSync(join(root, 'src'))
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true })
    mkdirSync(join(root, '.git'))
    writeFileSync(join(root, 'src', 'demo.txt'), 'x')
    writeFileSync(join(root, 'node_modules', 'pkg', 'i.js'), 'y')
    writeFileSync(join(root, '.git', 'config'), 'z')
    writeFileSync(join(root, '.env'), 'secret')
    symlinkSync(join(root, 'src', 'demo.txt'), join(root, 'link.txt'))
    execFileSync('/usr/bin/mkfifo', [join(root, 'pipe')])
    const snapshot = snap(root)
    let call
    register(
      { events: { on() {} }, panels: { post() {}, handle: (_, f) => (call = f) } },
      async id => ({ ...selection(snapshot, bots, id), home: root }),
      async () => ({ name: '文件预览.orcabotview', token: 'test' }),
      async args => {
        assert.deepEqual(args, ['file', 'open', '--path', '文件预览.orcabotview',
          '--worktree', home.worktreeId, '--focus', '--environment', 'local', '--json'])
        return { opened: true, worktree: home.worktreeId }
      },
    )
    const target = { workspaceId: home.worktreeId, bot: 'a', root: 'path:' + root }
    // the whole tree in one request, hidden and dependency files included
    const tree = await call({ ...target, op: 'tree' })
    const paths = tree.rows.map((r) => r.path)
    for (const want of [
      'src',
      'src/demo.txt',
      'node_modules',
      'node_modules/pkg',
      'node_modules/pkg/i.js',
      '.git',
      '.git/config',
      '.env',
      'link.txt',
    ])
      assert.ok(paths.includes(want), want)
    assert.equal(
      tree.rows.find((r) => r.path === 'link.txt').link,
      true,
      'symlink is flagged so the panel never opens it',
    )
    // Regular files open regardless of their names.
    const editor = { panel: { surface: 'editor', contributionId: 'preview' } }
    const display = { op: 'display', workspaceId: home.worktreeId, token: 'test' }
    for (const [path, text] of [['.env', 'secret'], ['node_modules/pkg/i.js', 'y']]) {
      assert.deepEqual(await call({ ...target, op: 'preview', path }), { opened: true })
      assert.equal((await call(display, editor)).text, text)
      assert.ok((await call(display, { panel: { surface: 'panel' } })).stale)
      assert.ok((await call({ ...display, token: 'invalid' }, editor)).stale)
      assert.ok((await call({ ...display, workspaceId: other.worktreeId }, editor)).stale)
    }
    for (const path of [
      '../outside',
      '/etc/hosts',
      'src/missing',
      'src',
      '.git',
      'link.txt',
      'pipe',
      'src/../.env',
    ]) {
      const result = await call({ ...target, op: 'preview', path })
      assert.ok(result.error, path)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Git file states stay exact and folder summaries use stable A > M > U priority', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bot-git-status-')))
  try {
    mkdirSync(join(root, 'src'), { recursive: true })
    mkdirSync(join(root, 'mixed'), { recursive: true })
    writeFileSync(join(root, 'src', 'modified.txt'), 'baseline')
    writeFileSync(join(root, 'mixed', 'modified.txt'), 'baseline')
    const git = args => execFileSync('/usr/bin/git', args, { cwd: root, stdio: 'ignore' })
    git(['init', '--quiet'])
    git(['config', 'user.name', 'Bot Files Test'])
    git(['config', 'user.email', 'test@example.invalid'])
    git(['add', '--', 'src/modified.txt', 'mixed/modified.txt'])
    git(['commit', '--quiet', '-m', 'baseline'])
    writeFileSync(join(root, 'src', 'modified.txt'), 'modified')
    writeFileSync(join(root, 'src', 'added.txt'), 'added')
    git(['add', '--', 'src/added.txt'])
    writeFileSync(join(root, 'mixed', 'modified.txt'), 'modified')
    writeFileSync(join(root, 'mixed', 'untracked.txt'), 'untracked')
    mkdirSync(join(root, 'untracked'))
    writeFileSync(join(root, 'untracked', 'loose.txt'), 'untracked')

    const data = snap(root)
    let call
    register(
      { events: { on() {} }, panels: { post() {}, handle: (_, fn) => (call = fn) } },
      async id => ({ ...selection(data, bots, id), home: root }),
    )
    const tree = await call({ workspaceId: home.worktreeId, bot: 'a',
      root: 'path:' + root, op: 'tree' })
    const rows = new Map(tree.rows.map(row => [row.path, row]))
    assert.equal(rows.get('src/modified.txt').gitStatus, 'M')
    assert.equal(rows.get('src/added.txt').gitStatus, 'A')
    assert.equal(rows.get('src').gitStatus, 'A')
    assert.equal(rows.get('mixed/modified.txt').gitStatus, 'M')
    assert.equal(rows.get('mixed/untracked.txt').gitStatus, 'U')
    assert.equal(rows.get('mixed').gitStatus, 'M')
    assert.equal(rows.get('untracked/loose.txt').gitStatus, 'U')
    assert.equal(rows.get('untracked').gitStatus, 'U')
    assert.equal(tree.rootStatus, 'A')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a switch during validation or cancellation before dispatch cannot release stale text', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bot-switch-')))
  try {
    writeFileSync(join(root, 'file.txt'), 'test')
    const data = snap(root)
    const req = { workspaceId: home.worktreeId, bot: 'a', root: 'path:' + root,
      op: 'preview', path: 'file.txt' }
    for (const mode of ['switch', 'abort', 'rebind']) {
      const controller = new AbortController()
      let call, reads = 0
      register(
        { events: { on() {} }, panels: { post() {}, handle: (_, fn) => (call = fn) } },
        async id => {
          const state = selection(data, bots, id)
          if (++reads === 2) {
            if (mode === 'switch') return selection(data, bots, other.worktreeId)
            if (mode === 'abort') controller.abort()
            if (mode === 'rebind') state.roots[0].path = '/other'
          }
          return { ...state, home: root }
        },
        async () => ({ token: "test" }),
        async () => { throw Error("unexpected open") },
      )
      assert.deepEqual(await call(req, { signal: controller.signal }), { stale: true })
      assert.equal(reads, 2)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
