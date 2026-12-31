# Bot 项目文件 v0.2.0

Cody · MIT

## 这个版本提供什么

- 在“Bot 文件”侧栏按当前 Bot 显示已关联的本机项目。切换 Bot 时清空旧树，没有关联时显示空状态。
- 目录树默认折叠，文件和文件夹显示图标；可按行展开或收回，也可使用现有“全部展开 / 全部收回”工具栏。隐藏文件、依赖和构建产物同样可见。
- Git 文件行只读显示 `A`、`U`、`M`。文件夹和项目根汇总后代状态；多个状态同时存在时优先级为 `A > M > U`。非 Git 项目或状态读取失败时隐藏标记。
- 点击文件保留 Bot 选中，并在当前 Bot 的中央标签只读预览最多 128 KiB 的 UTF-8 文本。符号链接、特殊文件和不支持的内容无法预览。

## 权限与兼容性

- 沿用 v0.1.9 的 `trusted-worker`、`workspace:read` 与 `storage:own`，没有新增 capability。
- 为获取 Git 装饰，worker 只调用项目目录范围的 `git status`，关闭可选锁、FSMonitor 与 untracked cache。失败时不显示标记；插件不会暂存、提交或改写项目仓库。
- 需要标准安装的 macOS Orca 1.4.327 或更新版本、系统 Python 3 和支持 JSON 的 SQLite。其他平台和远程项目未经验证。

## 安装与核验

标签公开后，从 [GitHub](https://github.com/fulixin/orca-bot-files) 安装固定版本。

```sh
orca plugin install fulixin/orca-bot-files@v0.2.0 --json
orca plugin list --json
```

代码插件需要用户授权。请先检查安装提示，再决定是否执行返回的批准命令。核对插件键 `fulixin.bot-files`、版本 `0.2.0` 和来源提交。来源提交应与仓库中 `v0.2.0` 指向的提交一致。[Gitee 镜像](https://gitee.com/fuxiaoxin89/orca-bot-files) 安装方式及卸载说明见 [README](README.md)。

## 隐私说明

敏感文件名与文本可能可见，预览没有自动脱敏。关闭标签后，最近一次正文可能留在内存中，直至切换或重启。预览会在对应 Bot 主目录创建或复用 `文件预览.orcabotview`；该占位文件只含格式前缀与随机标识，卸载后仍保留。

---

## v0.1.9

首个公开版本 · Cody · MIT

完整目录树默认展开。用户可按行或通过工具栏收回、展开目录；单击普通文件，在当前 Bot 的中央标签只读预览最多 128 KiB 的 UTF-8 文本。文件关联、Bot 切换清空、文件树安全边界和预览行为见同版 [README](README.md)。
