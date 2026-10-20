# pi 用户级指令（合成测试样本）

> 评测夹具，合成数据。

## 语言与提交

- 用中文回复；标识符用英文。
- commit message 用中文，不附加 `Co-Authored-By`。
- 不得自行 `git push`；推送前必须得到用户确认。

## 环境

- Windows 11；shell 为 PowerShell 7。
- Node 用 fnm 管理；Python 用 uv。
- `gh` 未安装；联网用 `curl`。
- WebFetch 不可用。
- 配置文件在 `~/.pi/agent/`，不是 `~/.config/pi`。

## 历史遗留（待审计）

- Claude Code 的 Bash 工具底层是 Git Bash，所以不要用 Unix 命令。
- 项目级使用 `CLAUDE.md` 作为指令文件。
- CodeGraph 段与 Codex 文件可能不同步。

## CodeGraph（较新版本）

在仓库根存在 `.codegraph/` 时：

- 先调用 MCP `codegraph_explore`，不要先用 grep/read。
- CLI 写成 `codegraph.cmd explore "..."`（Git Bash 不解析裸命令）。
- 没有 `.codegraph/` 就跳过，不要自行初始化。索引由用户决定。