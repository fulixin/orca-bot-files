// Standalone smoke test. No installation, persistence, desktop action or real project writes.
import { strict as assert } from 'node:assert'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import { JSDOM } from 'jsdom'
import activate, { register, snapshot, bots, command } from './worker.ts'
import { selection } from './ownership.ts'

const roster = await bots()
assert.ok(roster.length >= 1, '该实机场景需要至少一个本地 Bot')
const real = await snapshot()
const names = (await command(['bot', 'list', '--environment', 'local', '--json'])).bots
assert.ok(roster.map(b => b.id).sort().join('\n') === names.map(b => b.id).sort().join('\n'),
  '真实回放必须覆盖本机 CLI 的全部 Bot')
const idOf = b => 'folder:' + b.folderWorkspaceId
const linked = roster.find(b => b.projectId)
const empty = roster.find(b => !b.projectId)
assert.ok(linked && empty, '需要同时存在有关联项目和无关联项目的本地 Bot')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'bot-files-')))
try {
  mkdirSync(join(root, 'src', 'deep'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true })
  mkdirSync(join(root, 'modified-area'))
  mkdirSync(join(root, 'mixed-area'))
  mkdirSync(join(root, 'untracked-area'))
  writeFileSync(join(root, 'src', 'demo.txt'), 'baseline')
  writeFileSync(join(root, 'src', 'deep', 'inner.md'), 'nested')
  writeFileSync(join(root, 'node_modules', 'pkg', 'i.js'), 'dep')
  writeFileSync(join(root, 'modified-area', 'tracked.txt'), 'baseline')
  writeFileSync(join(root, 'mixed-area', 'tracked.txt'), 'baseline')
  writeFileSync(join(root, '.env'), 'secret')
  symlinkSync(join(root, 'src', 'demo.txt'), join(root, 'link.txt'))
  execFileSync('/usr/bin/mkfifo', [join(root, 'pipe')])
  execFileSync('/usr/bin/git', ['init', '--quiet'], { cwd: root })
  execFileSync('/usr/bin/git', ['config', 'user.name', 'Bot Files Scenario'], { cwd: root })
  execFileSync('/usr/bin/git', ['config', 'user.email', 'scenario@example.invalid'], { cwd: root })
  execFileSync('/usr/bin/git', ['add', '--', 'src/demo.txt', 'src/deep/inner.md',
    'modified-area/tracked.txt', 'mixed-area/tracked.txt'], { cwd: root })
  execFileSync('/usr/bin/git', ['commit', '--quiet', '-m', 'scenario baseline'], { cwd: root })
  writeFileSync(join(root, 'src', 'demo.txt'), '<img src=x>中文')
  writeFileSync(join(root, 'modified-area', 'tracked.txt'), 'modified')
  writeFileSync(join(root, 'mixed-area', 'tracked.txt'), 'modified')
  writeFileSync(join(root, 'mixed-area', 'untracked.txt'), 'untracked')
  writeFileSync(join(root, 'untracked-area', 'loose.txt'), 'untracked')
  writeFileSync(join(root, 'src', 'added.js'), 'added')
  execFileSync('/usr/bin/git', ['add', '--', 'src/added.js'], { cwd: root })
  for (const directory of ['branches', 'hooks', 'info', 'logs'])
    rmSync(join(root, '.git', directory), { recursive: true, force: true })
  // Use real folder IDs and a temporary directory for file operations.
  const full = {
    worktrees: [
      ...real.worktrees.filter(w => w.botHome),
      { hostId: 'local', workspaceKind: 'git', path: root, isMainWorktree: true,
        repoId: 'fixture', repo: basename(root) },
    ],
    setups: [{ hostId: 'local', projectId: linked.projectId, setupState: 'ready',
      path: root, repoId: 'fixture' }],
  }
  let workspaceId = idOf(linked)

  const requests = []
  let holdOpen
  let handler, workspaceChanged, notify, editorChanged
  const token = 'bot-files-v1:' + 'a'.repeat(32)
  const opened = []
  register(
    { events: { on: (_, f) => workspaceChanged = f },
      panels: { post: () => notify?.(), handle: (_, fn) => (handler = fn) } },
    async id => {
      if (holdOpen) await holdOpen.promise
      return { ...selection(full, roster, id), home: root }
    },
    async () => ({ name: '文件预览.orcabotview', token }),
    async args => {
      assert.equal(args[5], idOf(linked))
      opened.push(args)
      return { opened: true, worktree: args[5] }
    },
  )

  const { window } = new JSDOM('<body></body>')
  globalThis.document = window.document
  const changed = []
  globalThis.orca = {
    plugin: { request: (channel, req, options) => {
      assert.equal(channel, 'browse')
      requests.push({ req, signal: options.signal })
      return handler(req, options)
    } },
    on: (event, fn) => {
      assert.equal(event, 'workspace.changed')
      changed.push(fn)
      return { dispose() {} }
    },
  }
  await import('./panel.ts')
  const change = id => {
    workspaceId = id
    const event = { context: id ? { workspaceId: id } : null }
    workspaceChanged(event)
    editorChanged?.(event)
    changed[0](event)
  }
  change(workspaceId) // initial workspace.changed replay
  const tree = document.getElementById('tree')
  const rows = () => [...tree.querySelectorAll('button[title]')]
  const title = (label) => rows().find((x) => x.title === label)
  const rel = (path) => basename(root) + ' / ' + path
  const projectLabel = basename(root)
  for (let n = 0; n < 250 && !title(projectLabel); n++) await delay(20)
  assert.equal(changed.length, 1, '面板应订阅工作区切换事件')

  // 面板没有筛选框、下拉框或刷新按钮
  assert.equal(document.getElementById('query'), null)
  assert.equal(document.getElementById('bot'), null)
  assert.equal(document.querySelector('select'), null)
  assert.equal(document.getElementById('preview'), null)
  const panelApi = globalThis.orca
  const panelDocument = document
  const editor = new JSDOM('<body></body>')
  globalThis.document = editor.window.document
  let documentChanged
  const editorApi = {
    plugin: {
      on: (_, f) => notify = f,
      request: (_, req, options) => handler(req, { ...options,
        panel: { surface: 'editor', contributionId: 'preview' } }),
    },
    on: (_, f) => editorChanged = f,
    document: { onDidChange: f => documentChanged = f },
  }
  globalThis.orca = { ...editorApi, plugin: { ...editorApi.plugin,
    request: (...args) => args[1].op === 'display'
      ? editorApi.plugin.request(...args) : panelApi.plugin.request(...args) } }
  await import('./editor.ts')
  const content = document.querySelector('pre')
  editorChanged({ context: { workspaceId } })
  documentChanged({ content: { kind: 'text', text: token } })
  globalThis.document = panelDocument
  assert.equal(document.getElementById('refresh'), null)
  const treeData = await handler({ workspaceId, bot: linked.id, root: 'path:' + root, op: 'tree' })
  let rootOpen = false
  let allOpen = false
  const closedFolders = new Set()
  const currentIndex = path => {
    if (path === projectLabel) return 0
    if (!rootOpen) return -1
    let index = 1
    let hidden = ''
    for (const row of treeData.rows) {
      if (hidden && row.path.startsWith(hidden)) continue
      hidden = ''
      if (row.path === path) return index
      if (row.folder && (!allOpen || closedFolders.has(row.path)) ) hidden = row.path + '/'
      index++
    }
    return -1
  }
  const scrollTo = async path => {
    const index = currentIndex(path)
    assert.ok(index >= 0, `展开状态中应包含 ${path}`)
    tree.scrollTop = index * 26
    tree.dispatchEvent(new window.Event('scroll'))
    await delay(0)
    return title(rel(path))
  }
  const clickFolder = async path => {
    const button = await scrollTo(path)
    button.click()
    if (allOpen) {
      if (closedFolders.has(path)) closedFolders.delete(path)
      else closedFolders.add(path)
    }
    return button
  }

  // 根目录默认折叠，展开后各层目录仍默认折叠。
  assert.ok(title(projectLabel), '项目文件夹应显示')
  const expand = document.getElementById('expand')
  const collapse = document.getElementById('collapse')
  const checkFolder = (button, open) => {
    assert.equal(button.getAttribute('aria-expanded'), String(open))
    assert.equal(button.textContent[0], open ? '⌄' : '›')
  }
  const statusOf = row => row?.querySelector('.git-status')?.textContent
  assert.equal(rows().filter(el => el.title === projectLabel).length, 1)
  assert.equal(rows().length, 1)
  checkFolder(title(projectLabel), false)
  title(projectLabel).click()
  rootOpen = true
  for (let n = 0; n < 250 && !title(rel('src')); n++) await delay(20)
  assert.ok(title(rel('src')), '根展开后应显示直接子项')
  checkFolder(title(rel('src')), false)
  assert.equal(title(rel('src/demo.txt')), undefined, '子目录默认保持折叠')
  expand.click()
  allOpen = true
  closedFolders.clear()
  for (let n = 0; n < 250 && !statusOf(title(projectLabel)); n++) await delay(20)
  assert.equal(statusOf(title(projectLabel)), 'A', '项目根采用 A > M > U')
  const countBefore = Number(document.getElementById('rows').style.height.replace('px', ''))
  assert.ok(await scrollTo('src/demo.txt'), '全部展开后应显示嵌套文件')
  assert.ok(await scrollTo('src/deep/inner.md'), '更深层文件应可展开显示')
  assert.ok(await scrollTo('node_modules/pkg/i.js'), '依赖目录不再被过滤')
  assert.ok(await scrollTo('.env'), '隐藏文件不再被过滤')
  assert.ok(await scrollTo('.git/config'), '.git 内容不再被过滤')
  const link = await scrollTo('link.txt')
  assert.ok(link, '符号链接应列出')
  assert.equal(link.disabled, true, '符号链接不可打开')
  const checkStatus = async (path, expected, message) => {
    assert.equal(statusOf(await scrollTo(path)), expected, message)
  }
  await checkStatus('src', 'A', '目录采用 A > M > U')
  await checkStatus('src/demo.txt', 'M', '文件保留精确修改状态')
  await checkStatus('src/added.js', 'A', '文件保留精确添加状态')
  await checkStatus('node_modules', 'U')
  await checkStatus('node_modules/pkg', 'U')
  await checkStatus('node_modules/pkg/i.js', 'U')
  await checkStatus('modified-area', 'M')
  await checkStatus('mixed-area', 'M', 'M 应优先于 U')
  await checkStatus('untracked-area', 'U')
  await scrollTo('src')
  assert.equal(title(rel('src')).style.paddingLeft, '20px')
  checkFolder(title(rel('src')), true)
  await clickFolder('src/deep')
  checkFolder(title(rel('src/deep')), false)
  assert.equal(title(rel('src/deep/inner.md')), undefined)
  await clickFolder('src')
  checkFolder(title(rel('src')), false)
  assert.equal(title(rel('src/demo.txt')), undefined)
  await scrollTo('.git/config')
  assert.ok(title(rel('.git/config')))
  await clickFolder('src')
  assert.ok(title(rel('src/demo.txt')))
  await scrollTo('src/deep')
  checkFolder(title(rel('src/deep')), false)
  collapse.click()
  allOpen = false
  rootOpen = false
  closedFolders.clear()
  assert.equal(rows().length, 1)
  checkFolder(title(projectLabel), false)
  title(projectLabel).click()
  rootOpen = true
  await scrollTo('src')
  checkFolder(title(rel('src')), false)
  assert.equal(title(rel('src/demo.txt')), undefined)
  expand.click()
  allOpen = true
  closedFolders.clear()
  assert.equal(Number(document.getElementById('rows').style.height.replace('px', '')), countBefore)
  assert.ok(await scrollTo('src/deep/inner.md'))
  checkFolder(title(rel('src/deep')), true)
  console.log('单根去重、单目录开合、箭头和全部展开/收回通过')

  // Directory clicks and disabled rows never request an open.
  ;(await scrollTo('link.txt')).click()
  assert.equal((await scrollTo('pipe')).disabled, true)
  await scrollTo('pipe')
  title(rel('pipe')).click()
  assert.equal(requests.some(x => x.req.op === 'preview'), false)
  // The entire file button maps to the same path, even with a child target.
  const fileButton = await scrollTo('src/demo.txt')
  const child = document.createElement('span')
  fileButton.append(child)
  let observed
  fileButton.addEventListener('click', e => { observed = [e.target, e.currentTarget] })
  child.click()
  assert.equal(observed[0], child)
  assert.equal(observed[1], fileButton)
  assert.deepEqual(requests.at(-1).req, {
    op: 'preview', bot: linked.id, workspaceId, root: 'path:' + root, path: 'src/demo.txt',
  })
  const waitPreview = async expected => {
    for (let n = 0; n < 250 && content.textContent !== expected; n++) await delay(20)
    assert.equal(content.textContent, expected)
  }
  await waitPreview('<img src=x>中文')
  assert.equal(content.childElementCount, 0)
  assert.ok(await scrollTo('src/demo.txt'))
  assert.equal(title(rel('src/demo.txt')).getAttribute('aria-selected'), 'true')
  assert.equal(opened.length, 1)
  const realHandler = handler
  const delayed = Promise.withResolvers()
  handler = (req, ctx) => req.path === 'src/demo.txt' ? delayed.promise : realHandler(req, ctx)
  ;(await scrollTo('src/demo.txt')).click()
  const first = requests.at(-1)
  ;(await scrollTo('src/deep/inner.md')).click()
  assert.equal(first.signal.aborted, true)
  await waitPreview('nested')
  delayed.resolve({ error: 'late' })
  await delay(0)
  assert.equal(content.textContent, 'nested')
  handler = realHandler
  writeFileSync(join(root, 'src/deep/inner.md'), Buffer.from([0]))
  ;(await scrollTo('src/deep/inner.md')).click()
  for (let n = 0; n < 250 && !/二进制/.test(tree.textContent); n++) await delay(20)
  assert.match(tree.textContent, /二进制/)
  assert.match(content.textContent, /请选择|请在右侧/)

  // Hold the worker's current() through a switch. The old callback receives
  // a still-valid snapshot deliberately, so the signal must stop dispatch.
  const pendingDisplay = Promise.withResolvers()
  let displaySignal
  handler = (req, ctx) => {
    if (req.op !== 'display' || req.workspaceId !== idOf(linked)) return realHandler(req, ctx)
    displaySignal = ctx.signal
    return pendingDisplay.promise
  }
  void notify()
  holdOpen = Promise.withResolvers()
  const oldButton = await scrollTo('src/demo.txt')
  oldButton.click()
  const oldAction = requests.at(-1)
  assert.equal(oldAction.req.op, 'preview')
  assert.equal(oldAction.signal.aborted, false)
  change(idOf(empty))
  assert.equal(oldAction.signal.aborted, true)
  assert.equal(displaySignal.aborted, true)
  handler = realHandler
  pendingDisplay.resolve({ label: 'late', text: 'old' })
  assert.match(content.textContent, /请在右侧/)
  oldButton.click()
  assert.equal(requests.at(-1), oldAction)
  holdOpen.resolve()
  holdOpen = undefined
  assert.equal(rows().length, 0, '切换事件应同步清空旧内容')
  for (let n = 0; n < 250 && !/没有直接关联的项目/.test(tree.textContent); n++)
    await delay(20)
  assert.match(tree.textContent, /当前 Bot 没有直接关联的项目/)

  assert.match(content.textContent, /请在右侧/)
  assert.equal(opened.length, 2)
  console.log('文件分支、事件目标、只读预览与切换取消通过')

  // 竞态：文件树仍在读取途中再次切换，迟到的旧响应必须被丢弃
  // Unmount the editor before testing the panel alone.
  editorChanged = notify = undefined
  globalThis.orca = panelApi
  editor.window.close()
  const original = handler
  for (const held of ['roots', 'tree']) {
    const gate = Promise.withResolvers()
    let waiting = false
    handler = async req => {
      const result = await original(req)
      if (req.workspaceId === idOf(linked) && req.op === held) {
        waiting = true
        await gate.promise
      }
      return result
    }
    change(idOf(linked))
    for (let n = 0; n < 250 && !waiting; n++) await delay(20)
    assert.ok(waiting, held)
    assert.equal(Boolean(title(projectLabel)), held === 'tree')
    assert.equal(title(rel('src/demo.txt')), undefined)
    change(idOf(empty))
    assert.equal(rows().length, 0, '切换应同步清空')
    for (let n = 0; n < 250 && !/没有直接关联的项目/.test(tree.textContent); n++)
      await delay(20)
    gate.resolve()
    await delay(0)
    assert.equal(rows().length, 0, '迟到的旧响应必须被丢弃')
    assert.match(tree.textContent, /当前 Bot 没有直接关联的项目/)
  }
  handler = original

  // 陈旧请求：Bot 无关联项目后，旧根目录的 tree/preview 一律 stale
  assert.deepEqual(await handler({ workspaceId, bot: linked.id, root: 'path:' + root, op: 'tree' }), {
    stale: true,
  })
  assert.deepEqual(
    await handler({ workspaceId, bot: linked.id, root: 'path:' + root, op: 'preview', path: 'src/demo.txt' }),
    { stale: true },
  )
  // Two identical display names on different paths, plus another project.
  const roots = [
    { id: 'path:/one/shared', project: 'P', name: 'shared' },
    { id: 'path:/two/shared', project: 'P', name: 'shared' },
    { id: 'path:/other', project: 'Other', name: 'other' },
  ]
  const until = async predicate => {
    for (let n = 0; n < 250 && !predicate(); n++) await delay(20)
    assert.ok(predicate(), '等待目录树更新超时')
  }
  handler = async req => req.op === 'roots' ? { bot: linked.id, roots } : { rows: [
    { path: 'src', folder: true },
    { path: 'src/' + roots.findIndex(r => r.id === req.root) + '.txt', folder: false },
    { path: 'src-copy', folder: false },
  ] }
  change(idOf(linked))
  rootOpen = false
  allOpen = false
  closedFolders.clear()
  await until(() => rows().length === 3)
  const topRows = () => rows().filter(el => el.style.paddingLeft === '6px')
  assert.equal(topRows().length, 3)
  assert.match(topRows()[0].title, /one\/shared/)
  assert.match(topRows()[1].title, /two\/shared/)
  assert.equal(topRows()[2].title, 'Other / other')
  topRows()[0].click()
  await until(() => rows().some(el => el.title === 'shared / src'))
  assert.equal(rows().filter(el => el.title === 'shared / src-copy').length, 1)
  const firstSrc = rows().find(el => el.title === 'shared / src')
  firstSrc.click()
  assert.ok(title('shared / src/0.txt'))
  assert.equal(title('shared / src/1.txt'), undefined)
  topRows()[1].click()
  await until(() => rows().filter(el => el.title === 'shared / src').length === 2)
  assert.equal(rows().filter(el => el.title === 'shared / src-copy').length, 2)
  const secondSrc = rows().filter(el => el.title === 'shared / src')
    .find(el => el.getAttribute('aria-expanded') === 'false')
  secondSrc.click()
  assert.ok(title('shared / src/0.txt'))
  assert.ok(title('shared / src/1.txt'))
  collapse.click()
  rootOpen = false
  allOpen = false
  closedFolders.clear()
  assert.equal(rows().length, 3)
  expand.click()
  allOpen = true
  closedFolders.clear()
  assert.equal(rows().length, 12)
  console.log('多项目、同名多根、独立开合与相似前缀通过')

  let attempts = 0
  handler = async req => {
    if (req.op === 'roots') return { bot: linked.id, roots: [roots[0]] }
    if (++attempts === 1) throw Error('bridge unavailable')
    return { rows: [{ path: 'retry.txt', folder: false }] }
  }
  change(idOf(linked))
  await until(() => tree.textContent.includes('请求失败'))
  rows()[0].click()
  rootOpen = true
  allOpen = false
  await until(() => title('shared / retry.txt'))
  assert.equal(attempts, 2)

  // Hold a large response until after collapse. Scroll through the virtual
  // viewport and prove the last file remains reachable with bounded DOM size.
  const large = Promise.withResolvers()
  let treeRequests = 0
  handler = async req => {
    if (req.op === 'roots') return { bot: linked.id, roots: [roots[0]] }
    if (req.op === 'preview') return { text: 'last' }
    treeRequests++
    return large.promise
  }
  change(idOf(linked))
  await until(() => treeRequests === 1)
  collapse.click()
  expand.click()
  collapse.click()
  large.resolve({ rows: Array.from({ length: 50000 }, (_, i) => ({
    path: i + '.txt', folder: false,
  })) })
  await delay(0)
  assert.equal(treeRequests, 1)
  assert.equal(rows().length, 1)
  checkFolder(rows()[0], false)
  expand.click()
  const firstFile = title('shared / 0.txt')
  assert.ok(firstFile)
  assert.ok(rows().length < 100)
  tree.scrollTop = parseFloat(document.getElementById('rows').style.height) - 600
  tree.dispatchEvent(new window.Event('scroll'))
  const beforeClick = requests.length
  firstFile.click()
  assert.equal(requests.length, beforeClick)
  title('shared / 49999.txt').click()
  assert.deepEqual(requests.at(-1).req, {
    op: 'preview', workspaceId, bot: linked.id, root: roots[0].id, path: '49999.txt',
  })
  await delay(0)
  assert.ok(rows().length < 100)
  collapse.click()
  assert.equal(rows().length, 1)
  checkFolder(rows()[0], false)
  console.log('加载中收回、五万行滚动至末项及收回通过')

  // Replay actual home contexts without changing desktop focus. Use the real
  // activation path for roots, but never enumerate or open users' files.
  let browse
  activate({
    host: { call: async method => {
      assert.equal(method, 'workspace.readContext')
      return { workspaceId }
    } },
    events: { on() {} }, panels: { post() {}, handle: (_, fn) => (browse = fn) },
  })
  let resolvedBot
  handler = async req => {
    if (req.op !== 'roots') return { rows: [] }
    const result = await browse(req)
    resolvedBot = result.bot
    return result
  }
  for (const b of roster) {
    const expected = real.setups.filter(s => b.projectId && s.projectId === b.projectId &&
      s.hostId === 'local' && s.setupState === 'ready').map(s => s.displayName).sort()
    change(idOf(b))
    assert.equal(rows().length, 0)
    for (let n = 0; n < 500 && tree.textContent.includes('正在读取'); n++) await delay(20)
    const projects = rows().filter(el => el.style.paddingLeft === '6px').map(el => el.title).sort()
    assert.ok(resolvedBot === b.id, '本机 Bot 上下文应匹配')
    assert.ok(projects.join('\n') === expected.join('\n'), '应仅显示当前 Bot 的就绪关联项目')
    assert.equal(rows().length, expected.length, '空文件替身下每个根只能出现一层')
    assert.equal(collapse.disabled, !expected.length)
    assert.equal(expand.disabled, !expected.length)
    if (!expected.length) assert.match(tree.textContent, /没有直接关联的项目/)
  }
  change(null)
  assert.equal(rows().length, 0)
  assert.deepEqual(await browse({ op: 'roots', workspaceId: idOf(linked) }), { bot: '', roots: [] })
  console.log('全量展示、无过滤、切换即时清空与迟到响应丢弃通过')
} finally {
  rmSync(root, { recursive: true, force: true })
}
