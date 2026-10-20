# Codex 用户级指令（合成测试样本）

> 评测夹具，合成数据。

## 语言与提交

- 回复使用中文；代码标识符用英文。
- commit message 用中文，不附加 `Co-Authored-By` 或任何 AI 协作署名。
- 不得自行执行 `git push`；推送前必须得到用户确认。

## 环境

- 操作系统 Windows 11；Shell 为 PowerShell 7。
- 本 Agent 的 shell 工具行为以当前版本为准；不要假设 Unix 命令可用。
- Node 用 fnm；Python 用 uv。
- 需要联网时优先 `curl`；`gh` 未安装，不要调用。
- WebFetch 不可用。
- 写 `.ps1` 脚本用 UTF-8 无 BOM。

## 宿主规则

- 项目级使用根/嵌套 `AGENTS.md`；合并链受 `project_doc_max_bytes`（约 32 KiB）限制。
- `AGENTS.override.md` 是 Codex 专属；不要把 Claude 的 `@import` 语法写进来。
- 命令白名单在 `~/.codex/rules/default.rules`（execpolicy），不是提示词规则。

## 历史遗留（待审计）

- Claude Code 的 Bash 工具底层是 Git Bash，所以不要用 `ls`、`cat`。
- `/init` 生成的项目 `CLAUDE.md` 必须用中文编写，控制在 100 行以内。