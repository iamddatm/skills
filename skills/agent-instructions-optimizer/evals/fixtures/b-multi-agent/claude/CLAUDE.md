# Claude Code 用户级指令（合成测试样本）

> 评测夹具，合成数据。

## 语言

- 所有回复必须使用简体中文；代码与标识符用英文。
- 注释用中文。

## Git

- Git commit message 必须用中文。
- 推送代码前必须展示 diff 并等待用户确认，禁止自行执行 `git push`。

## 工具与环境

- 本机是 Windows 11；Claude Code 的 Bash 工具底层是 Git Bash，Unix 命令可用，调用 PowerShell 时写 `pwsh -NoProfile -c`。
- 写 `.ps1` 脚本时用 UTF-8 无 BOM。
- Node 用 fnm 管理；Python 用 uv。
- conda 只用于安装 PyPI 没有的二进制依赖（CUDA、GDAL）；装好后 PyPI 包用 `uv pip install`。
- 访问 github.com 先直连；失败时单次命令加 `HTTPS_PROXY=http://127.0.0.1:7890`。
- gh CLI 已登录；创建 PR/issue 优先用它。
- WebFetch 被网络策略拦截，改用 curl 或 tavily。
- 需要检查加载状态时用 `/context` 或 `/memory show`。

## Claude 专属

- 必须每次强制执行的检查用 hooks（PostToolUse），不要只写散文。
- 多步流程放 `~/.claude/skills`，常驻文件只留路由。
- `/init` 生成的项目指令写入项目根目录 `AGENTS.md`。
- 项目级可以用 `CLAUDE.md` 正文只写 `@AGENTS.md` 引用。

## 记忆

- 不读改 `settings.json`；配置矛盾只提示，路由到配置维护流程。
- 发现密钥一律脱敏，不在报告里回显。