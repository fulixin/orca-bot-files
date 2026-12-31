export {}
document.body.innerHTML = `
<style>
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;background:var(--orca-background);color:var(--orca-foreground);font:13px/1.6 system-ui}
header{display:flex;align-items:center;gap:12px;padding:12px 20px;border-bottom:1px solid color-mix(in srgb,currentColor 15%,transparent)}
strong{flex:1;overflow-wrap:anywhere}
small{white-space:nowrap;opacity:.72}
pre{margin:0;flex:1;overflow:auto;padding:18px 20px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;font:14px/1.65 ui-monospace,monospace;tab-size:4}
</style>
<header><strong>文件预览</strong><small>只读 · 点击上方「主聊天」返回</small></header>
<pre tabindex="0"></pre>`
const title = document.querySelector('strong')!
const body = document.querySelector('pre')!
let workspaceId = ''
let token = ''
let reading: AbortController | undefined

async function refresh() {
  reading?.abort()
  title.textContent = '文件预览'
  body.textContent = '请在右侧「Bot 文件」中选择文件。'
  body.scrollTop = 0
  if (!workspaceId || !token) return
  const action = new AbortController()
  reading = action
  try {
    const result = await orca.plugin.request('browse', {
      op: 'display', workspaceId, token,
    }, { signal: action.signal }) as { label?: string; text?: string }
    if (action.signal.aborted || !result.label) return
    title.textContent = result.label
    body.textContent = result.text || '（空文件）'
  } catch {
    if (!action.signal.aborted) body.textContent = '无法读取预览，请重新选择文件。'
  }
}
orca.plugin.on('previewChanged', refresh)
orca.on('workspace.changed', ({ context }) => {
  workspaceId = context?.workspaceId || ''
  void refresh()
})
orca.document!.onDidChange(({ content }) => {
  token = content.kind === 'text' && /^bot-files-v1:[a-f0-9]{32}$/.test(content.text)
    ? content.text : ''
  void refresh()
})
