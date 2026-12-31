# Bot 项目文件 v0.1.9

首个公开版本 · Cody · MIT

## 这个版本提供什么

- 在“Bot 文件”侧栏按当前 Bot 显示已关联的本机项目。切换 Bot 时清空旧树，没有关联时显示空状态。
- 默认展开完整目录树。可按行展开、收回，也可一次操作所有目录。隐藏文件、依赖和构建产物同样可见。
- 单击普通文件，在当前 Bot 的中央标签只读预览最多 128 KiB 的 UTF-8 文本。可直接返回主聊天。符号链接、特殊文件和不支持的内容无法预览。

## 安装与核验

标签公开后，从 [GitHub](https://github.com/fulixin/orca-bot-files) 安装固定版本。

```sh
orca plugin install fulixin/orca-bot-files@v0.1.9 --json
orca plugin list --json
```

代码插件需要用户授权。请先检查安装提示，再决定是否执行返回的批准命令。核对插件键 `fulixin.bot-files`、版本 `0.1.9` 和来源提交。来源提交应与仓库中 `v0.1.9` 指向的提交一致。[Gitee 镜像](https://gitee.com/fuxiaoxin89/orca-bot-files) 安装方式及卸载说明见 [README](README.md)。

## 授权前请了解

- 需要标准安装的 macOS Orca 1.4.327 或更新版本、系统 Python 3 和支持 JSON 的 SQLite。CLI 路径固定为 `/Applications/Orca.app/Contents/Resources/bin/orca`。其他平台和远程项目未经验证。
- `trusted-worker` 以当前用户权限运行，声明 `workspace:read` 和 `storage:own`。它通过本机 CLI 和对 Orca 内部配置库的只读查询解析项目关联。宿主配置结构变化可能导致无法匹配。
- 全量枚举可能超时。敏感文件名与文本可能可见，预览没有自动脱敏。关闭标签后，最近一次正文可能留在内存中，直至切换或重启。
- 预览会在对应 Bot 主目录创建或复用 `文件预览.orcabotview`。该占位文件只含格式前缀与随机标识，卸载后仍保留。
