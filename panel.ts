export {}
document.body.innerHTML = `
<style>
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;color:var(--orca-foreground);background:var(--orca-background);font:13px/1.5 system-ui}
main{display:flex;flex-direction:column;height:100%;padding:10px}
nav{display:flex;gap:6px;margin-bottom:6px}
nav button{font:inherit;color:inherit;background:transparent;border:1px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:5px;padding:3px 8px;cursor:pointer}
nav button:disabled{opacity:.45;cursor:default}
#tree{flex:1;min-height:0;overflow:auto;overflow-anchor:none}
#message:not(:empty){position:sticky;top:0;background:var(--orca-background);z-index:1}
#rows{position:relative}
#rows button{position:absolute;white-space:nowrap;left:0}
#rows button[aria-expanded]{font-weight:550}
#tree button{display:block;border:0;text-align:left;width:100%;overflow:hidden;text-overflow:ellipsis;border-radius:6px;cursor:pointer;color:inherit;background:transparent;font:inherit;padding:3px 6px}
#tree button:hover,nav button:enabled:hover{background:color-mix(in srgb,#5986ef 18%,transparent)}
#tree button:disabled{opacity:.5;cursor:default}
small{display:block;opacity:.8;padding:2px 6px;overflow-wrap:anywhere}
</style>
<main>
<nav aria-label="目录操作">
<button id="expand" aria-controls="tree">全部展开</button>
<button id="collapse" aria-controls="tree">全部收回</button>
</nav>
<div id="tree"><div id="message" role="status"></div><div id="rows"></div></div>
</main>`

type Entry = { path: string; folder: boolean; link?: boolean; special?: boolean }
type Root = { id: string; project: string; name: string }
type Reply = {
  bot?: string
  roots?: Root[]
  rows?: Entry[]
  error?: string
  stale?: boolean
}
const tree = document.getElementById('tree') as HTMLElement
const files = new Map<string, Entry[]>()
const list = document.getElementById('rows') as HTMLElement
const message = document.getElementById('message') as HTMLElement
const expand = document.getElementById('expand') as HTMLButtonElement
const collapse = document.getElementById('collapse') as HTMLButtonElement
// Root and entry objects stay stable across renders and never alias across roots.
const exceptions = new Set<Root | Entry>()
const pending = new Set<Root>()
const failures = new Map<Root, string>()
let defaultOpen = true
let roots: Root[] = []
let workspaceId = ''
let bot = ''
let notice = ''
let loading = true
let gen = 0
let opening: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined

async function request(
  input: { op: string; root?: string; path?: string },
  signal?: AbortSignal,
): Promise<Reply> {
  try {
    return await orca.plugin.request('browse', { workspaceId, bot, ...input }, { signal }) as Reply
  } catch {
    return { error: '请求失败，请重新展开目录或重新打开面板。' }
  }
}

// Any in-flight response becomes void the moment the generation changes.
function clearNow() {
  gen++
  opening?.abort()
  opening = undefined
  roots = []
  bot = ''
  notice = ''
  loading = true
  files.clear()
  pending.clear()
  failures.clear()
  exceptions.clear()
  defaultOpen = true
  tree.scrollTop = 0
  render()
}

async function fetchRoots() {
  const my = gen
  const result = await request({ op: 'roots' })
  if (my !== gen) return
  if (result.error) {
    notice = result.error
    loading = false
    render()
    return
  }
  bot = result.bot || ''
  roots = result.roots || []
  loading = false
  render()
  for (const root of roots) void loadRoot(root)
}

function switchSoon() {
  clearNow()
  clearTimeout(timer)
  timer = setTimeout(() => void fetchRoots(), 250)
}

async function loadRoot(root: Root) {
  if (pending.has(root)) return
  pending.add(root)
  failures.delete(root)
  const my = gen
  const result = await request({ op: 'tree', root: root.id })
  if (my !== gen) return
  pending.delete(root)
  if (result.stale) return switchSoon()
  if (result.error) failures.set(root, result.error)
  else files.set(root.id, result.rows || [])
  render()
}

async function previewFile(root: Root, path: string) {
  const my = gen
  opening?.abort()
  const action = new AbortController()
  opening = action
  const result = await request({ op: 'preview', root: root.id, path }, action.signal)
  if (my !== gen || opening !== action) return
  opening = undefined
  if (result.stale) return switchSoon()
  const next = result.error || ''
  if (notice !== next) {
    notice = next
    render()
  }
}

function isOpen(node: Root | Entry) {
  return defaultOpen !== exceptions.has(node)
}

function setAll(open: boolean) {
  if (open) {
    for (const root of roots) {
      if (!files.has(root.id)) void loadRoot(root)
    }
  }
  defaultOpen = open
  exceptions.clear()
  tree.scrollTop = 0
  render()
}
expand.onclick = () => setAll(true)
collapse.onclick = () => setAll(false)

type Line = { root: Root; entry?: Entry; label?: string }
const height = 26
const visible: Line[] = []
const mounted = new Map<number, HTMLButtonElement>()

function toggle(node: Root | Entry, index: number) {
  if (!exceptions.delete(node)) exceptions.add(node)
  render()
  mounted.get(index)?.focus({ preventScroll: true })
}

function makeRow(index: number) {
  const { root, entry, label } = visible[index]
  const button = document.createElement('button')
  const depth = entry ? entry.path.split('/').length : 0
  // Keep the disclosure arrow reachable even in a very narrow sidebar.
  button.style.paddingLeft = 6 + depth * 14 + 'px'
  if (depth > 4) button.style.paddingLeft = 'min(' + button.style.paddingLeft + ', 60%)'
  button.style.top = index * height + 'px'
  button.style.height = height + 'px'
  const name = entry ? entry.path.slice(entry.path.lastIndexOf('/') + 1) : label!
  button.title = entry ? root.name + ' / ' + entry.path : name
  if (entry?.link || entry?.special) {
    button.textContent = (entry.link ? '↗  ' : '–  ') + name
    button.disabled = true
  } else if (!entry || entry.folder) {
    const node = entry || root
    const open = isOpen(node)
    button.setAttribute('aria-expanded', String(open))
    button.textContent = (open ? '▾  ' : '▸  ') + name
    button.onclick = () => {
      if (!entry && !isOpen(root) && !files.has(root.id)) void loadRoot(root)
      toggle(node, index)
    }
  } else {
    button.textContent = '·  ' + name
    button.setAttribute('aria-label', '只读预览 ' + entry.path)
    // Use the bound entry, never a scroll index or text from the click target.
    const generation = gen
    button.onclick = () => {
      if (generation === gen && button.isConnected) void previewFile(root, entry.path)
    }
  }
  return button
}

// Keep the viewport and a buffer mounted. Retain overlapping buttons on scroll
// so a pointer-down followed by a small scroll does not lose the click.
function paint() {
  const top = Math.max(0, tree.scrollTop - message.offsetHeight)
  const start = Math.max(0, Math.floor(top / height) - 12)
  const end = Math.min(visible.length, Math.ceil((top + (tree.clientHeight || 600)) / height) + 12)
  for (const [index, el] of mounted) {
    if (index < start || index >= end) {
      el.remove()
      mounted.delete(index)
    }
  }
  let next: HTMLButtonElement | null = null
  for (let index = end - 1; index >= start; index--) {
    let button = mounted.get(index)
    if (!button) {
      button = makeRow(index)
      list.insertBefore(button, next)
      mounted.set(index, button)
    }
    next = button
  }
}
tree.addEventListener('scroll', paint)
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(paint).observe(tree)

function render() {
  visible.length = 0
  expand.disabled = collapse.disabled = !roots.length
  let status = notice || failures.values().next().value || ''
  if (!bot && !status)
    status = loading ? '正在读取当前 Bot…' : '未识别到当前 Bot，请在 Orca 中选择一个 Bot 后重试。'
  if (bot && !roots.length) status = '当前 Bot 没有直接关联的项目。'
  const labels = roots.map(root => root.project === root.name
    ? root.name : root.project + ' / ' + root.name)
  roots.forEach((root, i) => {
    const label = labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i])
      ? labels[i] : (i + 1) + '. ' + labels[i] + ' — ' + root.id.replace(/^path:/, '')
    visible.push({ root, label })
    if (!isOpen(root)) return
    const rows = files.get(root.id)
    if (!rows) {
      if (!status) status = '文件加载中…'
      return
    }
    // browse.py returns depth-first rows. Skip only descendants of a closed
    // directory, including when the next sibling has a shared name prefix.
    let hidden = ''
    for (const entry of rows) {
      if (hidden && entry.path.startsWith(hidden)) continue
      hidden = entry.folder && !isOpen(entry) ? entry.path + '/' : ''
      visible.push({ root, entry })
    }
  })
  message.replaceChildren()
  if (status) {
    const note = document.createElement('small')
    note.textContent = status
    message.append(note)
  }
  mounted.clear()
  list.replaceChildren()
  list.style.height = visible.length * height + 'px'
  paint()
}

// Orca replays the current context on subscription, including on panel open.
clearNow()
orca.on('workspace.changed', ({ context }) => {
  workspaceId = context?.workspaceId || ''
  switchSoon()
})
