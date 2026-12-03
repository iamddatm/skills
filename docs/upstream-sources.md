# 上游技能来源与同步记录

本仓库改编类技能的「上游出处 + 抓取快照」集中登记于此。原创技能不上榜。

目的只有一个：上游更新后，能拿登记的 commit 与留存的原始副本做 diff，把改动同步过来，而不是靠记忆猜测。

本文件由 `x-upstream-skill-sync` 技能维护：同步前先读各技能的「本地改动」，同步后必须追加「同步日志」。

## 登记表

| 本地技能 | 上游 | 快照 commit | 抓取时间 | 原始副本 |
|---|---|---|---|---|
| [i-have-adhd](../skills/i-have-adhd) | [ayghri/i-have-adhd](https://github.com/ayghri/i-have-adhd) → `skills/i-have-adhd/` | `5a9244e`（2026-09-15，路径最后一次提交） | 2026-12-03 | `docs/upstream-backups/i-have-adhd/` |
| [ask-ui](../skills/ask-ui) | [Angus221/ak.skills_sample](https://github.com/Angus221/ak.skills_sample/tree/main/skills/ask-ui) | `982c332`（2026-08-15，路径最后一次提交） | 2026-12-03 | `docs/upstream-backups/ask-ui/` |
| [dotnet-best-practices](../skills/dotnet-best-practices) | [github/awesome-copilot](https://github.com/github/awesome-copilot/tree/main/skills/dotnet-best-practices) | `caab1f6`（2026-02-24，路径最后一次提交） | 2026-12-03 | `docs/upstream-backups/dotnet-best-practices/` |
| [grill-with-docs-ui](../skills/grill-with-docs-ui) | [mattpocock/skills](https://github.com/mattpocock/skills/tree/main/skills/engineering/grill-with-docs) | `447ca70`（2026-08-15，路径最后一次提交） | 2026-12-03 | `docs/upstream-backups/grill-with-docs/` |

快照按「技能路径最后一次提交」登记：上游大仓库（awesome-copilot、mattpocock/skills）的整体 commit 与单个技能无关，查历史时用 `commits?path=<技能路径>`。快照保留上游技能目录下的全部文本文件（`agents/`、`references/`、`scripts/`、`assets/app/` 等）；二进制截图只随本地技能分发，不进快照（无法 diff）。

## 同步流程

实际操作按 `x-upstream-skill-sync` 技能执行（三方合并、禁止覆盖、同步日志）；下面是命令速查。

1. 查上游技能路径的当前 commit（不要用大仓库的整体 commit）：

   ```powershell
   # 直连失败（超时 / SSL 报错）时，先加代理前缀
   $env:HTTPS_PROXY = 'http://127.0.0.1:7890'
   gh api 'repos/ayghri/i-have-adhd/commits?path=skills/i-have-adhd&per_page=1' --jq '.[0].sha'
   ```

2. 与登记表里的快照 commit 比对。相同即无需同步。
3. 下载新版上游文件到临时目录，与 `docs/upstream-backups/<技能>/` 下的原始副本做 diff，得到上游这一段的改动。
4. 把上游改动逐条应用到 `skills/<技能>/`（`SKILL.md`、脚本、前端、references 等），同时保住下面「本地改动」列出的内容——两侧都碰过的地方要手工合并。
5. 用新版覆盖原始副本，并更新登记表的 commit 与抓取时间。

## i-have-adhd

- **上游**：<https://github.com/ayghri/i-have-adhd>，技能目录 `skills/i-have-adhd/`
- **快照 commit**：`5a9244e`（main，2026-09-15，技能路径最后一次提交）；首次快照 `1ecea19`（2026-10-11）未触及该路径，内容一致
- **抓取时间**：2026-12-03
- **原始副本**：`docs/upstream-backups/i-have-adhd/`（`SKILL.md` 仍与上游逐字节一致）

2026-12-03 核对：仓库从 `1ecea19` 到 `08ef211` 有 18 个新提交，全部在安装脚本、插件清单、扩展与测试；`skills/i-have-adhd/` 路径自 `5a9244e` 起未变，`SKILL.md`、`agents/gemini.toml`、`agents/openai.yaml` 均无需同步。

### 本地改动

1. **删除「具体时间估计」的全部内容**，因为 AI 给出的评估时间经常不准，反而误导。具体删了三处：
   - frontmatter `description` 里的 `give specific time estimates`
   - 「What ADHD changes about reading」的事实 4（"Time estimates feel uniform…"），标题随之由 "Five facts" 改为 "Four facts"
   - 规则 6「Give specific time estimates」整节，其后规则依次上移一位（原 7–10 变为 6–9）
   - 「When to break the rules」第 6 条里 `point time estimates at whoever executes the steps` 一句

   除此之外与上游逐字相同，未翻译、未改写，便于后续 diff。

2. **`agents/` 已收录**（`gemini.toml`、`openai.yaml`）：`openai.yaml` 原样保留；`gemini.toml` 内嵌同一套规则的精简版，已同步删除第 6 条时间估计规则，后续规则上移（原 7–10 变为 6–9），与 `SKILL.md` 的本地改动保持一致。上游若改动规则，这两个文件需要按语义重新对齐。

### 同步要点

上游改动规则编号或增删规则时，本地的「规则 6 已删除」偏移会失效，需重新按语义对齐编号，而不是直接套用上游的序号。

## ask-ui

- **上游**：<https://github.com/Angus221/ak.skills_sample>，技能目录 `skills/ask-ui/`
- **快照 commit**：`982c332`（main，2026-08-15，`skills/ask-ui` 路径最后一次提交）
- **抓取时间**：2026-12-03
- **原始副本**：`docs/upstream-backups/ask-ui/`（未收录 `assets/qa/` 截图）

### 本地改动

1. **中文重写 `SKILL.md`**，并补充 ID 3-128 安全字符约束、故障处理表、反例与禁止操作表、`--data-dir` 一致性提示等纪律内容。
2. **答案主文本字段由上游 `customText` 改名为 `text`**，脚本、前端、schema 与文档统一使用本地命名。
3. **已收录上游的 `agents/openai.yaml`、`design-qa.md` 与 `assets/qa/`**；`design-qa.md` 中的本机绝对路径改为技能内相对路径，`customText` 改为本地 `text`，其余设计 QA 记录保持原样。

### 同步要点

- 字段映射：上游 `customText` = 本地 `text`；`supplementaryText` 两侧同名。合并上游改动时按本地命名落盘，不要直接把 `customText` 带进来。
- **2026-12-03 同步 `982c332`**：
  - 新增逐题 `supplementaryText`（前端可展开输入、后端 2000 字符校验、schema 与 `SKILL.md` 说明）；选择题的 `text` 输入改为勾选“其他”时才显示，不再兼作补充说明。
  - 直连 `ask` 改为复用持久服务器：后续轮次沿用稳定 URL 与已打开的页面，需要重开时传 `--open`；轮次结束不关闭服务器，任务结束用 `stop` 清理。
  - 提交成功后显示提交确认覆盖层（5 秒倒计时）。
  - 直连轮次（`deliveryMode: direct`）不再触发 wake 适配器。
- 本地自测 `node skills/ask-ui/scripts/self-test.mjs` 覆盖上述行为，合并后可用来回归。

## grill-with-docs-ui

- **上游**：<https://github.com/mattpocock/skills>，技能目录 `skills/engineering/grill-with-docs/`
- **快照 commit**：`447ca70`（main，2026-08-15，路径最后一次提交）
- **抓取时间**：2026-12-03
- **原始副本**：`docs/upstream-backups/grill-with-docs/`

### 本地改动

本地是编排改编（`grill-with-docs-ui`）：以 grilling + domain-modeling 为基础，把每轮问题改为经 ask-ui 表单提问，并补齐轮次、文档写入、回退与禁止操作规则。

已收录上游 `agents/openai.yaml`，`display_name` / `short_description` 按本地改编后的技能定位改为 “Grill with Docs (UI)”。

### 同步要点

- 上游 `SKILL.md` 正文只有一句“调用哪两个技能”。2026-08-15 的三次提交把它最终定为「分别调用两次 Skill 工具」，本地已在 `REQUIRED SUB-SKILLS` 后补上同样的约束。
- 本次同步了 ask-ui 的 `supplementaryText` 语义，因此本地答案解析改为：补充说明以 `supplementaryText` 为准，选择题未勾 `__other__` 时 `text` 不再视为补充。
- 上游若改动 grilling / domain-modeling 的接口或问题形态，需要同时核对本地的「grilling → QuestionSet」映射。

## dotnet-best-practices

- **上游**：<https://github.com/github/awesome-copilot>，技能目录 `skills/dotnet-best-practices/`
- **快照 commit**：`caab1f6`（2026-02-24，路径最后一次提交）
- **抓取时间**：2026-12-03
- **原始副本**：`docs/upstream-backups/dotnet-best-practices/`

### 本地改动

中文翻译版，章节与条目与上游一一对应。

### 同步要点

2026-12-03 核对：上游路径最后一次提交早于本地改编基线（2026-08-12），无需同步。上游更新后按章节 diff 合并译文。

## 同步日志

### 2026-12-03 · ask-ui

- **上游**：`Angus221/ak.skills_sample` → `skills/ask-ui`
- **commit**：首次补登快照 `982c332`（此前未留存；确认是路径当前最后一次提交）
- **上游变更**：`982c332` 的全部改动——逐题 `supplementaryText` 补充说明、直连 `ask` 复用持久服务器与 `--open`、提交确认覆盖层、直连轮次抑制 wake、`agents/openai.yaml`
- **本地适配**：保留 `text` 字段命名并新增同名 `supplementaryText`；选择题 `text` 输入改为仅“其他”模式；`SKILL.md` 保持中文重写结构与故障表/反例；收录 `design-qa.md` 并把本机路径改为相对路径、`assets/qa/` 随技能分发
- **跳过 / 偏离**：无
- **验证**：`node skills/ask-ui/scripts/self-test.mjs` 通过；相关脚本 `node --check` 通过

### 2026-12-03 · i-have-adhd（技能文件无变化）

- **上游**：`ayghri/i-have-adhd` → `skills/i-have-adhd`
- **commit**：路径最后提交 `5a9244e`（2026-09-15）；仓库整体 `1ecea19` → `08ef211`，但 18 个新提交均未触及该路径
- **上游变更**：无技能文件变化（全部在安装脚本、插件清单、扩展与测试）
- **本地适配**：无需合并；本次补收录 `agents/openai.yaml` 与 `agents/gemini.toml`，`gemini.toml` 已按本地改编删除时间估计规则
- **验证**：`upstream-sync status --since 1ecea19` 报告该路径无变化；diff 确认 `SKILL.md` 与 `agents/` 和快照一致

### 2026-12-03 · grill-with-docs-ui

- **上游**：`mattpocock/skills` → `skills/engineering/grill-with-docs`
- **commit**：首次补登快照 `447ca70`（路径当前最后一次提交）
- **上游变更**：三次措辞提交，最终要求「分别调用两次 Skill 工具」加载 grilling 与 domain-modeling
- **本地适配**：在 `REQUIRED SUB-SKILLS` 后补同一调用约束；答案解析对齐 ask-ui 的 `supplementaryText` 语义；补收录 `agents/openai.yaml`，显示名适配为 “Grill with Docs (UI)”
- **跳过 / 偏离**：无
- **验证**：`SKILL.md` 与上游/本地字段语义逐项核对

### 2026-12-03 · dotnet-best-practices（无变化）

- **上游**：`github/awesome-copilot` → `skills/dotnet-best-practices`
- **commit**：`caab1f6`（路径最后一次提交，早于本地改编基线 2026-08-12）
- **上游变更**：无
- **本地适配**：无需
- **验证**：diff 仅显示中英翻译差异；`upstream-sync status` 确认路径 commit 未变