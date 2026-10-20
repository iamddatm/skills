# 跨 Agent 指令文件参考

本文件是**缓存**，不是权威。每次优化前先按官方文档刷新目标 Agent 的对应行；参考表与官方文档冲突时以官方文档为准，并把差异写进报告。

**核实日期**：2026-10-20（本机路径为实存；官方规则以各项目文档为准）。

> 范围：本技能只改写用户级文件。下表的项目级路径只用于判断可发现性/重复，不写项目文件；`MOVE` 到项目级只输出迁移建议。

## 证据强度

| 标记 | 含义 |
|---|---|
| **实存** | 本机用户目录下该文件真实存在，已读取 |
| **官方** | 官方文档明确写出的路径/规则/限制 |
| **社区** | 社区约定或第三方工具的实现，官方未明确 |
| **未核实** | 没有直接证据；不要写成事实，不要据此删除/迁移 |

## 刷新流程

1. 确认目标 Agent 的版本/产品面（CLI / IDE / 云端 / 桌面）。
2. 查官方文档：指令/规则/记忆、配置、工具、权限、更新日志/迁移说明。
3. 用只读命令核实机器状态（工具是否安装、登录状态、版本）。
4. 把「来源 URL + 访问日期 + 版本/产品面 + 置信度」写进报告。
5. 查不到 → 标「未核实」，相关结论只 `ASK`。

---

## 1. 来源地图

| Agent | 用户级（本机实存） | 项目级 | 加载方式 | 导入/语法 | 证据 |
|---|---|---|---|---|---|
| **Claude Code** | `~/.claude/CLAUDE.md` | `CLAUDE.md`（根/嵌套）、`CLAUDE.local.md`、`.claude/rules/*.md` | always-loaded（根链）；rules 可按 `paths:` 作用域 | `@path` 导入（最多 4 跳）；hooks/skills 是 Claude 专属 | 实存 + 官方 |
| **Codex** | `~/.codex/AGENTS.md` | `AGENTS.md`（根/嵌套）；`AGENTS.override.md`（Codex 文档有，其他宿主需核实） | always-loaded；合并链受 `project_doc_max_bytes` 限制 | 无标准导入；`~/.codex/config.toml` | 实存 + 官方 |
| **pi** | `~/.pi/agent/AGENTS.md` | `AGENTS.md` | always-loaded | 未见导入/frontmatter；配置根 `~/.pi` | 实存 + 官方 |
| **Qoder CN** | `~/.qoder-cn/AGENTS.md`（国际版 CLI 文档为 `~/.qoder/AGENTS.md`） | `AGENTS.md`；Qoder IDE `.qoder/rules`（项目级） | always-loaded；IDE 与 CLI 能力不同 | 未见导入/frontmatter；CLI memory 另见文档 | 实存 + 官方 |
| **Gemini CLI** | `~/.gemini/GEMINI.md` | `GEMINI.md`（根/嵌套） | always-loaded | `@file` 导入；`contextFileName` 可配置 | 实存 + 官方；2026-06 起个人版迁移 Antigravity，产品面需核实 |
| **Cursor** | 无标准文件（User Rules 在应用设置） | `.cursor/rules/*.mdc`、`.cursorrules`（旧） | 规则可按 `globs`/`alwaysApply` | frontmatter：`description`/`globs`/`alwaysApply` | 官方；本机无 user 文件 |
| **GitHub Copilot** | 无统一文件（VS Code 个人设置/instructions） | `.github/copilot-instructions.md`、`.github/instructions/*.instructions.md` | 仓库级 always；instructions 按 `applyTo` | `applyTo` frontmatter；产品面矩阵不同 | 官方；本机无 user 文件 |
| **opencode** | `~/.config/opencode/AGENTS.md`（未安装，未核实） | `AGENTS.md` | always-loaded | `opencode.json` instructions | 官方；本机未装 |
| **Aider** | 无标准全局文件 | `CONVENTIONS.md`（需在 `.aider.conf.yml` 引用） | opt-in | `--read` / conf | 社区 |
| **Windsurf** | 应用设置 | `.windsurfrules`、`.windsurf/rules/**` | always / glob | globs | 社区/官方混合 |
| **Cline** | 应用设置 | `.clinerules`（文件或目录） | always | 无标准导入 | 社区 |
| **Roo Code** | 应用设置 | `.roo/rules/**` | always | 无标准导入 | 社区 |
| **Zed** | 应用设置 | `.rules` | always | 无标准导入 | 社区 |
| **Amazon Q** | 应用设置 | `.amazonq/rules/**` | always | 无标准导入 | 社区 |
| **JetBrains Junie** | 应用设置 | `.junie/guidelines.md` | always | 无标准导入 | 社区 |
| **OpenHands** | 应用设置 | `.openhands/microagents/*.md` | always / trigger | 无标准导入 | 社区 |

> 本机没有 Cursor/Copilot 的用户级指令文件；不要为了「统一」凭空创建。用户级规则通常在应用设置里，或需要用户明确指定文件。

---

## 2. 重点 Agent 差异

### Claude Code

- 用户级：`~/.claude/CLAUDE.md`；项目级：根/嵌套 `CLAUDE.md`、`CLAUDE.local.md`、`.claude/rules/*.md`。
- 加载：根链 always-loaded；`.claude/rules` 可用 `paths:` 做路径作用域。
- `AGENTS.md`：v2.1.277+ 原生支持。默认在工作目录及以上**没有** `CLAUDE.md`/`.claude/CLAUDE.md`/`CLAUDE.local.md` 时读 `AGENTS.md`；有则只读 `CLAUDE.md`。`~/.claude/CLAUDE.md`、managed `CLAUDE.md`、`.claude/rules/` 不参与该判断，不会抑制项目 `AGENTS.md`。
- 导入：`@path`，最多 4 跳；导入文件同样在启动时加载，不节省上下文；导入文件不存在会静默加载空内容。
- `.claude/rules/*.md` 只认 `paths:`；写成 Cursor 风格 `globs:` 会被忽略并可能全量加载。
- 大小：官方建议每个 `CLAUDE.md` <200 行；单文件 >4 MiB 会被跳过（2026-10 官方 memory 文档）。auto memory 首次加载最近 200 行或 25KB。
- skill description + when_to_use 约 1,536 字符是技能加载限制，不是 `CLAUDE.md` 的限制。
- 验证：`/context`（看 Memory files）、`/memory`；v2.1.283+ 可跑 `/doctor prompt-audit`。
- 专属：hooks、slash commands、skills、subagents、`CLAUDE.local.md`。不要把 hooks/slash 命令写进共享 AGENTS.md。

### Codex

- 用户级：`~/.codex/AGENTS.md`；项目级：根/嵌套 `AGENTS.md`。
- 合并链受 `project_doc_max_bytes` 限制，默认约 32 KiB；超出会截断。
- `AGENTS.override.md` 出现在 Codex 文档中，官方 AGENTS.md 规范不定义；不要假设其他宿主也支持或都叫这个名字，按各自文档核实。
- `~/.codex/rules/default.rules` 是命令 allowlist（execpolicy），不是提示词规则；不要把它当 AGENTS.md。
- 验证：用当前版本的状态/重载命令；无法验证就写「未验证」。

### pi

- 用户级：`~/.pi/agent/AGENTS.md`；配置根是 `~/.pi`，不是 `~/.config/pi`。
- 本机文件是 Codex 的近似副本，但 CodeGraph 段更新；不要假设两者会自动同步。
- 未见导入/frontmatter；按完整文件维护。

### Qoder（Qoder CN / QoderWork）

- Qoder CN（本机）：`~/.qoder-cn/AGENTS.md`；国际版 Qoder CLI 文档写 `~/.qoder/AGENTS.md`。两者是不同产品面，不要互相套用；项目级：`AGENTS.md`。
- Qoder IDE 文档只确认项目级 `.qoder/rules`；全局能力在 Qoder CLI 文档，IDE 是否支持按当前版本核实。`~/.qoder/rules` 不是已确认的全局路径，不要凭空创建。
- QoderWork 的 `~/.qoderwork/awareness/main/AGENTS.md` 可能是**空模板**，不要当完整配置；其产品文档位置未核实。
- 验证：Qoder CLI/IDE 各自的状态/重载命令；无法验证写「未验证」。

### Gemini CLI

- 用户级：`~/.gemini/GEMINI.md`；项目级：根/嵌套 `GEMINI.md`。
- 支持 `@file` 导入和 `contextFileName` 配置（以当前版本为准）。
- 2026-06-18 起个人免费/Pro/Ultra 账户迁移到 Antigravity CLI；企业与 API 通道状态按当前公告核实。不要把「已停服」写成对所有产品面成立。
- 本机 `GEMINI.md` 只有 CodeGraph 片段：标为「不完整/场景片段」，不要擅自按其他 Agent 补齐。

### Cursor

- 用户级：无标准文件，User Rules 在应用设置；不要凭空创建 `~/.cursor/rules/`。
- 项目级：`.cursor/rules/*.mdc`（legacy `.cursorrules`）；frontmatter `description`/`globs`/`alwaysApply`。
- `.cursor/rules/` 下的普通 `.md` 可能被忽略；用 `.mdc`。
- 500 行是官方建议，不是硬限制。
- 验证：Cursor 的 Rules 面板/状态；无法验证写「未验证」。

### GitHub Copilot

- 用户级：无统一文件；VS Code 个人 instructions/settings。
- 项目级：`.github/copilot-instructions.md`；路径作用域 `.github/instructions/*.instructions.md` + `applyTo`。
- 不同产品面（GitHub.com / CLI / VS Code Agent Host / VS Code Local）支持矩阵不同；不要假设一套规则全产品生效。
- 验证：对应产品面的 instructions 状态；无法验证写「未验证」。

### opencode

- 用户级：`~/.config/opencode/AGENTS.md`（官方，未在本机核实）；项目级 `AGENTS.md`；`opencode.json` 可配置 instructions。
- 未安装时不要创建；需要时先查官方文档。

---

## 3. Always-loaded vs on-demand

| 类型 | 例子 | 成本 | 审计优先级 |
|---|---|---|---|
| always-loaded | 用户级 `CLAUDE.md`/`AGENTS.md`/`GEMINI.md`、根指令文件 | 每次会话都付费 | 最高；先删噪声/冲突 |
| path-scoped | `.claude/rules` `paths:`、Cursor `globs`、Copilot `applyTo`、嵌套 `AGENTS.md` | 触发时才付费 | 中；检查 glob 是否匹配、是否静默失效 |
| opt-in | Aider `CONVENTIONS.md`、按需 docs | 用户/工具显式读取 | 低；确认是否真的被读取 |

**默认保守**：加载行为不明确时按 always-loaded 计，并在报告标 `†`。

---

## 4. Out of scope

不审计、不评判：

- 项目级指令文件的改写：只读参考；迁移建议由项目维护流程落地。
- `README.md`、`CONTRIBUTING.md`、`docs/**` 等人类文档。
- lockfile、manifest、CI 配置：它们是**证据**，不是记忆。
- prompt/transcript 归档、session logs：历史，不是指令。
- `settings.json` / `config.toml`：可能含密钥；只提示配置矛盾，路由 `update-config`。

报告中可以写「未审计」，不要顺手改。

---

## 5. 跨文件冲突规则

**冲突 = 同一主题、不同值**。主题包括：包管理器、测试命令、构建命令、目录布局、owner、语言策略、`/init` 目标、网络工具、Shell 事实。

- 两侧都带 `file:line`：`CLAUDE.md:12 ↔ AGENTS.md:20`。
- 只报「同一主题不同值」；单纯正文不同不算。
- 先判断是：真冲突 / Agent 专属覆盖 / 重复 / 过期 / 空模板。
- 能判断归属 → 给建议；判断不了 → `ASK`，不要强制统一。
- 冲突不重复计数：如果一侧已被单独标为失效/漂移，把冲突折进那条证据，不再单列。

---

## 6. 「勿复制」清单

以下事实/语法**不要跨 Agent 复制**：

- 「Claude Code 的 Bash 是 Git Bash」——Codex/Pi/Qoder 的 Shell 工具不同。
- Claude hooks、slash commands、tools 名、`@import` 语法。
- Codex `AGENTS.override.md`、execpolicy、sandbox 规则。
- Cursor frontmatter（`globs`/`alwaysApply`）写进 `.claude/rules`（Claude 只认 `paths:`）。
- Copilot `applyTo` 写进其他 Agent。
- 某个 Agent 的 `gh` 登录状态、WebFetch 可用性、代理端口、模型名。
- 某个 Agent 的 skill description 长度/加载预算。

共享内容用纯 Markdown；Agent 专属语法放专属文件/段落。

---

## 7. 加载验证

| Agent | 首选验证 | 无法验证时 |
|---|---|---|
| Claude Code | `/context`、`/memory` | 新会话在无关目录问「列出当前加载的用户级规则 3 条」 |
| Codex | 当前版本的状态/重载命令 | 标「未验证」 |
| pi | 当前版本的状态/重载命令 | 标「未验证」 |
| Qoder | CLI/IDE 各自的状态/重载命令 | 标「未验证」 |
| Gemini CLI | 当前版本的状态/重载命令 | 标「未验证」 |
| Cursor | Rules 面板/状态 | 标「未验证」 |
| Copilot | 对应产品面的 instructions 状态 | 标「未验证」 |

**不要声称「已加载」而没有命令输出/面板证据。** 无法验证就写「未验证」。

---

## 8. 密钥与隐私

- 指令文件里出现 `sk-`、`ghp_`、`AKIA`、Bearer、`api_key/token/password` 等，报告一律 `[REDACTED]`。
- 不读取 `settings.json`/`config.toml`；如果用户提到配置里有密钥，建议迁到环境变量/凭据管理。
- 备份前发现密钥：先停下，不复制备份；让用户决定。
- 不要把用户级文件的原文/路径写进公开仓库；真实 pilot 只用仓库外副本。

---

## 9. 来源

- Anthropic Claude Code memory / best practices：以当前官方文档为准（`/memory` 可验证）。
- OpenAI Codex customization / best practices：`developers.openai.com/codex/customization/overview`、`developers.openai.com/codex/learn/best-practices`。
- AGENTS.md 规范：`github.com/agentsmd/agents.md`（不定义全局路径/导入/合并）。
- Cursor rules：`cursor.com/docs/rules`。
- GitHub Copilot custom instructions：`docs.github.com/en/copilot/reference/custom-instructions-support`。
- Gemini CLI：`geminicli.com/docs/cli/gemini-md`。
- Qoder：`docs.qoder.com/cli/memory`、`docs.qoder.com/user-guide/rules`。
- pi：`pi.dev/docs/latest/configuration`。
- opencode：`opencode.ai/docs/rules`。
- 13 Agent 文件地图（社区整理）：`github.com/stalebrainlabs/stalebrain` 的 `references/memory-sources.md`。
- 加载/漂移规则（社区实现，作证据参考）：`github.com/alifurkangokce/driftlint`。

> 以上 URL 是 2026-10-20 调研所得；使用前重新访问并记录日期。官方文档可能迁移/改名。