# Bot 项目文件 · 0.2.0

在 Orca 的“Bot 文件”侧栏浏览当前 Bot 关联的本机项目。单击文件即可在中央标签中预览文本，切回主聊天时保留文件树。

[GitHub](https://github.com/fulixin/orca-bot-files) · [Gitee](https://gitee.com/fuxiaoxin89/orca-bot-files) · [版本说明](RELEASE.md) · [发布流程](PUBLISHING.md)

独立的 Orca 中文侧栏插件。面向 macOS、标准路径安装的 Orca 桌面版 1.4.327 及以上，需要可用的 /usr/bin/sqlite3（支持 JSON）和 /usr/bin/python3（可能需要 Xcode 命令行工具）。其他平台、远程工作区和未来版本未验证。运行不需要 npm 依赖。插件固定调用 `/Applications/Orca.app/Contents/Resources/bin/orca`，仅将其他路径的 CLI 加入 PATH 无法替代它。

## 使用

1. 面板顶部提供“全部展开”和“全部收回”，下方是文件树，没有筛选框、标题栏、Bot 或项目下拉框、手动关联和刷新按钮。
2. 无需手动选择 Bot：每次请求都核对面板当前的 Bot 主目录，只显示该 Bot 配置的项目在本机的主工作区，每个根目录只显示一行。项目名与根目录名相同时只显示一次，不同时同一行列出两者，同名的多个根用序号和完整路径区分。当前 Bot 没有关联项目时，面板在切换到该 Bot 或打开插件的瞬间同步清空旧内容并显示空列表提示，绝不保留上一个 Bot 或旧项目的文件，也不会回退到其他 Bot 或默认项目。切换时仍在途的旧读取响应按世代编号直接丢弃，不会迟到回渲染。
3. 关联项目下的全部文件一次性列出并默认折叠，不做任何名称过滤：隐藏文件、.git、node_modules 等依赖与构建目录、常见凭据名文件都会显示；点击整行即可展开或收回目录，箭头与展开状态同步。单独收回父目录会保留子目录状态。“全部收回”只保留根行，再打开根时子目录仍收起。“全部展开”恢复所有层级。文件行显示图标和选中态；符号链接和特殊文件列出但不可打开。
4. Git 项目中的普通文件只读显示 `A`（已添加）、`U`（未跟踪）或 `M`（已修改）。目录与项目根行汇总后代文件，混合状态按固定优先级 `A > M > U` 显示。非 Git 项目或状态读取失败时隐藏标记。状态读取只调用 Git 的 `status` 命令，不执行暂存、提交或其他写操作。
5. 单击普通文件，在当前 Bot 的中央“文件预览.orcabotview”标签中只读查看 UTF-8 文本。左侧保持原 Bot，右侧保留“Bot 文件”。可滚动、复制或选择其他文件。点击上方“主聊天”切回，或点标签的 × 关闭。空文件、二进制特征、编码不支持或超过 128 KiB 时显示提示。插件不会编辑、执行或删除项目文件。

## 权限与安全边界

- `trusted-worker` 以当前用户的系统权限运行，声明的能力不会将它限制在沙箱内。仅在信任源码和项目时授权。插件不注册命令或快捷键。面板订阅 workspace.changed，打开时接收当前上下文，随后每次切换立即清空。每次请求携带 workspaceId，worker 用 workspace.readContext 复核，并在本机 worktree ps 中精确定位非归档 botHome。缺失、歧义或过期时不展示文件。
- bot list 没有提供项目绑定。插件从 ~/Library/Application Support/Orca/orca-profile-index.json 定位当前配置，使用系统 sqlite3 只读查询 profiles/<配置 ID>/profile-state.db 中 bots 与 botsNewerAgents 的本机 Bot ID、folderWorkspaceId 和 projectId。此处依赖 Orca 内部数据结构，版本变化可能导致无法识别，失败时不会猜测归属。
- 按 folderWorkspaceId 匹配 Bot，再以 projectId 查找本机 project setups 中已就绪的项目，要求路径和 repoId 同时匹配唯一的非归档主工作区。保留绝对路径和隐藏目录等根路径检查。Bot 创建或接管的子工作区及其父子关系不代表项目绑定。
- workspace:read 用于当前上下文和事件。固定调用本机 Orca CLI 的 worktree ps 与 project setups（--environment local --json），不保存项目缓存。storage:own 仅保留原声明。
- 为显示 `A/U/M`，worker 在关联项目根目录调用 `/usr/bin/git status --porcelain=v1 -z --untracked-files=all -- .`，并禁用可选锁、FSMonitor 与 untracked cache。它不调用 Git 写操作；目录优先级为 `A > M > U`。非 Git workspace、命令超时或读取失败时不显示 Git 标记。
- 文件操作使用本插件的 browse.py。tree 与 preview 均逐层以目录描述符和 O_NOFOLLOW 校验路径，拒绝穿越段和绝对文件名。仅点击后读取普通文件，检查打开前后的文件类型和身份，最多读取 128 KiB 加一个检测字节。严格解码 UTF-8 并拒绝 NUL 等控制字符，无法识别所有恰好符合文本格式的二进制数据。正文和文件名只按文本显示，不解析 HTML 或 Markdown。隐藏文件可能包含秘密，请只在可信工作区使用。
- 读取后复核 Bot 和项目根。自定义编辑器按扩展名匹配，worker 调用本机 Orca CLI file open --worktree 指向当前 Bot 的 folder 工作区，使用 --focus 显示标签。普通项目路径会指向另一个工作区。插件没有申请 workspace:write 或调用 editor.open。
- 首次成功读取后在 ~/.orca/bots/<目录>/文件预览.orcabotview 创建并复用一个 0600 的 45 字节普通文件，只含格式前缀和随机标识，不写项目路径或正文。同名冲突、符号链接或多硬链接会拒绝预览。切换为源码模式只会看到占位标识，勿编辑。关闭标签、卸载后占位文件仍在，可在不用时自行删除。
- worker 在内存中保留当前一次预览，切换文件或 Bot、重启 worker 后清空。编辑器仅通过匹配的工作区和标识取回内容。关闭标签不会通知 worker 清除缓存。切换会取消在途请求并丢弃迟到结果，已交给宿主的标签聚焦动作无法撤回。
- 整棵树一次请求返回。面板只渲染可视区域及邻近行，滚动即可查看其余文件。超大目录的全量枚举和数据传输仍会占用较多内存与时间，读取超时按错误提示。

## 已知限制

- 工作区查询最多请求 1,000 项。若宿主报告列表截断，插件停止匹配。文件树枚举限时 20 秒，输出缓冲区为 32 MiB。超大项目可能无法展示。
- `.env`、私钥等文件可能出现在树中，符合文本条件时也可预览。共享屏幕或复制文本前请检查内容。只读预览不等于脱敏。
- 本机配置库结构、工作区归属和自定义编辑器行为依赖 Orca 版本。此版本不支持手动补充关联或编辑项目文件。Git 标记仅覆盖 `A/U/M`；删除状态不显示。

## 安装与核对

以下命令适用于对应标签公开后。先检查仓库和代码。示例中的 `orca` 指上述 CLI，可使用完整路径执行。选择一种来源即可。

```sh
# GitHub 固定版本
orca plugin install fulixin/orca-bot-files@v0.2.0 --json

# 或使用 Gitee 镜像
orca plugin install https://gitee.com/fuxiaoxin89/orca-bot-files.git --ref v0.2.0 --json
```

[社区页面](https://orca.dev/plugins/fulixin/orca-bot-files) 收录后，可搜索 `fulixin.bot-files` 或执行 `orca plugin install fulixin.bot-files --json`。社区命令获取目录提供的版本，可能随时间变化。

首次安装代码插件通常返回 `approval_required`。核对来源、版本、权限、侧栏和预览编辑器，确认信任后再运行 Orca 当次给出的批准命令。执行 `orca plugin list --json` 核实版本与实际插件键，再打开“Bot 文件”。GitHub、Gitee 和本地目录的发布者可能不同，已有 `local.bot-files` 的用户应避免同时启用多个副本。

## 停用与卸载

先关闭预览标签。可在 Orca 插件管理中停用插件，或核实插件键后卸载。以下示例仅适用于 GitHub 或社区来源，其他来源以列表显示的键为准。

```sh
orca plugin uninstall fulixin.bot-files --json
```

卸载会移除插件及其专属存储。各 Bot 主目录中的 `文件预览.orcabotview` 仍会保留。仅在确认是本插件生成的占位文件且没有其他副本使用时手动删除，不要按扩展名批量清理。

## 开发验证

场景脚本读取本机 Bot 工作区列表和项目配置以验证关联，不读取真实项目文件，也不会把 Bot 名称、标识或项目名写入输出。

在临时副本中运行，勿将 .orca 类型缓存或 node_modules 打入分发目录。独立场景需要 Node 26、至少各一个已关联本机项目和未关联项目的 Bot；场景在临时 Git 仓库中验证默认折叠、文件精确状态及目录 `A > M > U` 汇总、全树开合、五万行滚动、只读预览、文本转义、编辑器身份核对、切换时同步清空与迟到响应丢弃。它以真实配置及 CLI 数据回放各 Bot 的工作区事件，用模拟宿主上下文验证面板项目行，文件操作只针对临时目录，不会真正切换视图或安装插件。

```sh
orca plugin test . --json
orca plugin types . --json
npm install --no-save --ignore-scripts typescript@5.9.3 @types/node@26.6.12 jsdom@26.1.0
npx tsc -p .
/usr/bin/python3 -B test_browse.py
node scenario.mjs
```

## 许可

Copyright (c) 2026 Cody · [MIT](LICENSE)
