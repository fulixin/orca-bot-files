# 维护者发布指南

## 发布目标

| 项目 | v0.2.0 候选约定 |
| --- | --- |
| 插件 | Bot 项目文件，清单 ID 为 `bot-files` |
| 版本 | 清单 `0.2.0`，附注标签 `v0.2.0`，Release 标题为 Bot 项目文件 v0.2.0 |
| GitHub | https://github.com/fulixin/orca-bot-files |
| Gitee | https://gitee.com/fuxiaoxin89/orca-bot-files |
| 社区 | https://orca.dev/plugins/fulixin/orca-bot-files |
| 许可 | MIT，Cody |

本候选以远端 `v0.1.9` 为发布基线，清单不写死 publisher，Orca 按仓库所有者确定发布者。GitHub 和社区的预期插件键为 `fulixin.bot-files`，Gitee 以安装提示为准。

## 发布前检查

1. 确认公开范围、许可和候选差异均获批准。核对源码基线与批准后的逐文件摘要。若内容变化，重新审查并验证。
2. 仓库根只包含以下 14 个文件。排除本机资料、凭据、审查记录、截图、缓存、生成的类型和依赖目录。检查文档与测试夹具，确保没有真实用户或项目数据。
   - `orca-plugin.json`、`worker.ts`、`panel.ts`、`editor.ts`、`ownership.ts`、`browse.py`
   - `ownership.test.mjs`、`scenario.mjs`、`test_browse.py`、`tsconfig.json`
   - `README.md`、`LICENSE`、`RELEASE.md`、`PUBLISHING.md`
3. 在干净副本运行下列检查，然后在单独副本按 [开发验证](README.md#开发验证) 执行类型检查、单测和场景回放。检查会运行插件代码，仅对已检查的可信源码执行。核对侧栏、中央预览、切换清空及无关联状态。记录内容哈希和测试结果，证据放在发布目录外。

```sh
orca plugin validate . --json
orca plugin inspect . --json
orca plugin check . --json
```

## 双平台发布与回读

1. 获得公开发布授权后，分别确认 GitHub 和 Gitee 登录账号、仓库归属和写权限。仅在确认目标不存在且有创建权限时创建公开空仓库。不要在仓库 URL 或文档中保存凭据。
2. 在 v0.2.0 候选获得主人明确接受后，从批准文件生成发布提交，记录提交号与 Git 树哈希。用同一提交建立附注标签 `v0.2.0`。向两个平台推送相同的 `main` 和标签。若目标已有冲突内容，停止并核对，不强推。
3. 从两个远端分别读取 `main`、标签对象及其解引用提交。核对两端提交、树、文件清单、清单版本和许可。以 [版本说明](RELEASE.md) 为正文，附上实际提交号和树哈希，分别创建并回读 Release。某一平台无法创建时，单独记录缺项。
4. 给 GitHub 仓库添加 `orca-plugin` 主题，回读主题并检查社区页面和社区目录中的插件键、版本与来源。索引尚未出现时标明等待索引，提供 [固定版本安装方式](README.md#安装与核对)。社区目录由索引器生成。
5. 在独立环境核对固定标签的安装提示和提交。仅在另有授权时安装或更新本机插件。若请求超时，先查远端状态，再补缺失步骤。已公开的版本保持不变，修复使用新的补丁版本。
