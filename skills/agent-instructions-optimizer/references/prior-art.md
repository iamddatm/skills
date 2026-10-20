# GitHub 开源参考（2026-10 调研）

本文件记录调研过的开源项目、可借鉴的检查/流程、以及**不要照搬**的部分。链接与数据以 2026-10-20 访问为准；使用前重新核实。

## 结论

主流 linter/optimizer 以**项目级**为主；用户级工具较少，且没有同时做「多 Agent 各自适配 + 不强制同文」的。本技能的差异点是：

- **用户级**全局指令（`~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md` 等）；
- **按 Agent 宿主分别适配**（系统提示、工具、权限、加载规则、语法）；
- **不强制正文一致或单一真源**，只对齐真正共享的语义；
- **先审计 + 处置表 + ASK，确认后才改写**。

---

## 1. 最值得借鉴的项目

### 1.1 anthropics/claude-plugins-official → `claude-md-management` 插件中的 `claude-md-improver` 技能

- 类型：官方 Claude Code 插件技能（项目级）。
- 链接：https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-md-management/skills/claude-md-improver
- 借鉴：
  - **先出质量报告，再更新**；用户批准后才改。
  - 6 维评分：Commands/Workflows（20）、Architecture Clarity（20）、Non-Obvious Patterns（15）、Conciseness（15）、Currency（15）、Actionability（15）。
  - 常见问题：失效命令、缺失依赖、过时架构、缺环境变量、坏测试命令、未记录 gotcha。
  - 全局默认放 `~/.claude/CLAUDE.md`，个人本地覆盖用 `CLAUDE.local.md`。
- 不照搬：它偏项目级「补全」（加命令/架构/模板），本技能偏用户级「删/改写/建议迁移」。

### 1.2 wrsmith108/claude-md-optimizer

- 类型：Claude Code 技能（项目级，约 26★）。
- 链接：https://github.com/wrsmith108/claude-md-optimizer
- 借鉴：
  - **Essential / Reference / Redundant** 三级分类。
  - 按格式原生机制做渐进披露：Claude `@import` / `.claude/rules`；AGENTS.md 嵌套文件 / `.agents/instructions`；Copilot `applyTo` / `.github/copilot`。
  - **零信息损失**：逐字提取，不摘要；校验总行数、链接、essential 内容。
  - 先计划、后执行；`MOVE` 只在内容确实偶尔使用时做。
- 不照搬：它把「移动」作为主要优化手段；本技能只在 Reference/长流程时 MOVE，且用户级文件通常不需要复杂的子文档树。

### 1.3 CaesiumY/agents-md-optimizer

- 类型：Claude Code 技能（多格式，约 3★）。
- 链接：https://github.com/CaesiumY/agents-md-optimizer
- 借鉴：
  - **10 秒可发现过滤器**：Agent 用 Glob/Grep/Read 能在约 10 秒内找到 → 删除。
  - `discoverable / operational / verbose` 分类。
  - gotcha mining：从源码找非显然的运行知识（MUST/HACK/TODO、退出策略、超时、隐式语义、平台差异、限流）。
  - `--report-only` / `--dry-run`。
- 不照搬：**不自动把挖出的 gotcha 写进文件**；本技能只把它们放进「建议（未写入）」，由用户决定。

### 1.4 0xmariowu/AgentLint

- 类型：linter / Claude Code 插件（约 59★；58 checks）。
- 链接：https://github.com/0xmariowu/AgentLint
- 借鉴：
  - 6 维检查：Findability、Instructions、Workability、Continuity、Safety、Harness。
  - 强调词密度（IMPORTANT/ALWAYS/NEVER 过多反而降低遵循）。
  - 规则具体性公式：**Don't X. Instead Y. Because Z.**
  - 矛盾规则、死重规则（模型本来会做）、含糊规则（无决策边界）。
  - 入口文件 60–120 行甜点区（社区经验值；官方当前建议 <200 行、单文件 >4 MiB 跳过）。
  - 会话日志：重复指令、被忽略的规则、缺失规则建议。
- 不照搬：58 条全量检查、单一健康分、自动 fix；本技能只借检查目录，脚本宁漏勿误。

### 1.5 alifurkangokce/driftlint

- 类型：linter / CLI（约 61★）。
- 链接：https://github.com/alifurkangokce/driftlint
- 借鉴：
  - 死路径、死命令、死导入、死 glob、死链接。
  - `load-budget`：AGENTS.md 32 KiB、Windsurf/Devin 12k 字符、约 150 条指令遵循上限、skill description 截断。
  - `silent-config`：AGENTS.md 因上方 CLAUDE.md 从未加载；`CLAUDE.local.md` 切换加载；`.claude/rules` 只认 `paths:`；Cursor 普通 `.md` 被忽略。
  - `missing-rationale`：只有 never/always/must 没有理由的规则墙——「没人敢删的规则」。
  - `twin-drift`：**只在有证据时报**（近似副本漂移、同一命令/路径不一致、过期镜像），对有意不同的文件保持安静。
  - 精度研究：宁漏勿误；模板/生成器仓库要折叠/忽略。
- 不照搬：自动 fix；把所有差异当 drift；把行数/体积当质量目标。

### 1.6 stalebrainlabs/stalebrain

- 类型：技能 + CLI（跨 13 Agent 的记忆审计，约 5★）。
- 链接：https://github.com/stalebrainlabs/stalebrain
- 借鉴：
  - Claim 分类：PATH（30d）、SCRIPT（30d）、SYMBOL（45d）、DEP（60d）、FACT（90d）、OWNER（90d）、CONVENTION（120d）、**OPINION 跳过不评判**。
  - 验证配方：路径用 Glob + git 历史找重命名；脚本查定义不执行；依赖查 lockfile/manifest；约定抽样 3–5 个文件。
  - 无法验证 → UNVERIFIABLE，明确说「不知道」，不猜。
  - Provenance stamp / 审计日期，便于增量复审。
  - Approve-only：每个修改等用户确认。
  - 13 Agent / 18+ 文件位置地图。
- 不照搬：半衰期硬规则、健康分公式；本技能只把它当排序启发式。

---

## 2. 次要参考

| 项目 | 类型 | 可借 | 不借 |
|---|---|---|---|
| `giacomo/agents-lint` | linter（约 15★） | 新鲜度评分；路径/npm/make/依赖/框架过时；跨文件 package manager/script conflict；Claude memory 文件 | 自动 fix；把 path asymmetry 强制同步 |
| `geuneda/claude-md-optimizer` | 技能（约 5★） | 评分/反模式；注意力位置（U 形）；注入顺序；用户级 ≤50 行（最优 <30）；引用需触发条件 | 把中文指令改英文；把行数当硬指标 |
| `Pinkers01/claude-md-optimizer` | GUI（0★） | 全局文件的 section keep/move/delete；重复/矛盾检测；slim master + memory tree；报告 | 浏览器工具；按 35k 机械压缩 |
| `aspenkit/aspens` | CLI（约 102★） | 按 import graph 生成 scoped skills；post-commit sync；项目级渐进披露 | 生成项目架构；用户级不适用 |
| `Bl0omZ/claude-md` | 生成技能（约 5★） | 用户级/项目级双 scope；用户级 ≤150 行；6 维 rubric | 自动写 Karpathy 通用行为规则 |
| `tairov/awesome-agents.md` | 清单 | 更多 AGENTS.md 资源/示例 | 不是优化工具 |
| `agentsmd/agents.md` | 规范 | AGENTS.md 开放格式基线 | 不定义全局路径/导入/合并 |

**相邻工具**（只作背景，不直接借）：`geekiyer/context-drift`、`YawLabs/ctxlint`、`alexknowshtml/claude-memory-health`、`manuelsampedro1/agent-memory-audit`、`Priyanshu-byte-coder/contextrot`。

---

## 3. 本技能借了什么

| 借点 | 来源 | 落点 |
|---|---|---|
| 先报告后更新 / approve-only | 官方 `claude-md-improver`、wrsmith、stalebrain | 第 2 步 CHECKPOINT |
| 10 秒可发现过滤器 | CaesiumY | 五问第 2 问、rubric 4.2 |
| Essential/Reference/Redundant | wrsmith | 第 3 步内容分级 |
| MOVE 零信息损失 | wrsmith | 第 3 步、rewrite-patterns |
| 强调词密度 / 规则具体性 / 矛盾/死重/含糊 | AgentLint | rubric 4.3/4.4/4.7、脚本 |
| 死路径/命令/导入/glob、load-budget、silent-config | driftlint | 脚本契约、cross-agent |
| twin-drift 只在有证据时报 | driftlint | 跨文件冲突规则 |
| Claim 分类/验证/OPINION 跳过 | stalebrain | rubric 第 3 节、脚本 |
| 13 Agent 文件地图 | stalebrain | cross-agent 来源地图 |
| 注意力位置 / 注入顺序 | geuneda | rubric 4.7 |
| 全局文件 keep/move/delete | Pinkers01 | 处置表 |
| 6 维质量评分 | 官方 `claude-md-improver` | 报告摘要（可选） |

---

## 4. 本技能不借什么

- **不强制单一真源/同文**：driftlint 的 twin-drift 明确对有意不同的文件保持安静；本项目也要求按 Agent 各自适配。
- **不自动生成/自动 fix**：AgentLint/driftlint/wrsmith 有自动修复；本技能默认只提案，用户确认后才改。
- **不自动添加通用行为规则**：Bl0omZ 的 Karpathy baseline 是通用行为；本技能问「模型是否已经知道」。
- **不自动添加 gotcha**：CaesiumY 会挖 gotcha；本技能只放「建议（未写入）」。
- **不建议把中文改英文**：geuneda 用 token 效率建议；语言是用户偏好，不能为省 token 擅自改。
- **不把行数/分数当质量判决**：不同来源口径冲突；预算只作 info 提示。
- **不做项目级架构生成**：aspens 的 import graph/scoped skills 适合项目级，不是用户级主场景。
- **不写项目级文件**：项目级 `MOVE` 只输出迁移建议；本技能只改写用户级文件。

---

## 5. 可选外部工具

如果用户本机已安装，可把输出作为**额外证据**（不要求安装、不成为依赖）：

- `npx agentlint-ai check`（AgentLint）
- `npx @alifurkangokce/driftlint`（driftlint）
- `npx agents-lint`（agents-lint）

使用前确认版本、路径、输出格式；不要把外部工具的 verdict 直接当成本技能的 DELETE 依据。

---

## 6. 调研来源

- GitHub 搜索：`CLAUDE.md optimizer`、`AGENTS.md optimizer`、`CLAUDE.md linter`、`AGENTS.md linter`、`agent instructions audit`、`agent memory audit`、`context rot`（2026-10-20）。
- 各项目 README/SKILL.md/references（2026-10-20 访问）。
- Anthropic `claude-plugins-official` 的 `claude-md-management` 插件、其 `claude-md-improver` 技能及 `quality-criteria.md`（2026-10-20；插件名曾变化，使用前重新核实）。
- OpenAI Codex customization / AGENTS.md 规范。
- 社区研究：ETH Zurich context-file 评估、stalebrain 的 claim 半衰期、driftlint 的精度研究。

> 开源项目更新很快；引用具体检查/阈值前先看当前 README，并在报告中注明核实日期。