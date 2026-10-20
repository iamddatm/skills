# 改写模式：Before / After

改写不是「润色」，而是让规则**可执行、可验证、符合目标 Agent**。优先最小 diff；只有用户批准才整篇重写。

## 目录

1. 规则形状
2. 16 类 Before / After 模式（通用建议 → 删除、系统重复 → override、项目事实 → MOVE 建议、可发现事实 → 指针、含糊要求 → 门禁、纯否定 → 替代方案、过时事实 → 约束、重复 → MERGE、教程 → 指针、强调词 → 收敛、一刀切 → 收窄、人格提示 → 删除、文件树 → 链接、无触发条件引用 → 加「何时读」、机器事实 → 探测、Agent 专属事实错配 → 回迁）
3. MOVE 零信息损失协议
4. 不要改写的对象
5. 改写后自检

## 规则形状

好规则通常长这样：

```
当 <可观察条件> 时，做 X 而不是 Y，因为 Z。
```

- **可观察条件**：Agent 能识别的情境（文件类型、命令、错误症状、路径、工具）。
- **动作**：具体做什么/不做什么。
- **理由**：为什么；失败驱动规则尤其要写症状。
- **一个想法一条**：不要把三个规则塞进一个长句。

避免：「注意」「尽量」「视情况」「保持良好」「适当处理」——它们没有可观察条件。

---

## 1. 通用编程建议 → 删除

**Before**

```markdown
## 代码质量
- 编写整洁、可维护的代码
- 遵循 SOLID / DRY / KISS
- 使用有意义的变量名
- 正确处理错误
- 为关键逻辑写测试
```

**After**

删除。模型本来就知道；重复还会引发过度应用（为小功能堆测试/抽象）。

除非有具体政策：

```markdown
- 每个 bug 修复必须先写一个能复现的失败测试，再改实现。
```

---

## 2. 系统提示重复 → 删除或写成 override

**Before**

```markdown
- 不确定时先提问
- 不要编造 API
- 先思考再行动
```

**After**

删除（该 Agent 系统提示已覆盖）。

如果是更严格的覆盖，保留并写清楚：

```markdown
- push 前必须展示 diff 摘要并等待用户确认；系统默认的「危险操作确认」不够严格。
```

---

## 3. 项目事实 → MOVE 建议

**Before**（用户级文件）

```markdown
- 本项目使用 PostgreSQL 16，端口 5432
- 测试命令是 pnpm test:unit
- 新接口要同步 OpenAPI 文档
```

**After**（建议移到项目 `AGENTS.md`；本技能只输出迁移块，不写项目文件）

```markdown
- 数据库：PostgreSQL 16，端口 5432
- 测试：`pnpm test:unit`（全量 `pnpm test` 需要 20 分钟，默认不跑）
- 新增/修改接口必须同步 `docs/openapi.yaml`
```

全局文件只留一行路由：

```markdown
- 项目命令与约定见项目根 `AGENTS.md`。
```

---

## 4. 可发现事实 → 删除或指针

**Before**

```markdown
- 项目用 TypeScript + React
- 代码在 src/ 目录
- 包管理器是 npm
```

**After**

删除（读 `package.json`/目录即可）。如果 Agent 可能不知道入口：

```markdown
- 不确定命令/结构时，先读项目 `README.md` 与 `package.json`，不要猜。
```

**指针要带触发条件**：

```markdown
- 改数据库迁移时，先读 `docs/migrations.md`。
```

不要只放裸链接；裸链接在长上下文里等于不可见。

---

## 5. 含糊要求 → 具体门禁

**Before**

```markdown
- 对生产环境要小心
- 性能很重要
- 安全第一
```

**After**

```markdown
- 任何写生产库、部署、删除数据的操作：执行前列出影响范围，等待用户明确确认。
- 新增查询必须说明预期数据量与索引；没有索引的大表扫描需要先讨论。
- 外部输入一律在边界校验；不要把用户输入拼进 SQL/命令。
```

---

## 6. 纯否定 → 替代方案 + 理由

**Before**

```markdown
- 不要用 npm
- 不要用 conda 装 PyPI 包
- 不要提交 .env
```

**After**

```markdown
- 本项目用 pnpm；不要用 npm 生成 `package-lock.json`（会和 `pnpm-lock.yaml` 冲突）。
- conda 只用来装 PyPI 没有的二进制依赖；PyPI 包用 `uv pip install`，避免两套包管理互相覆盖。
- `.env` 已在 `.gitignore`；不要提交，也不要把密钥写进代码/日志。
```

---

## 7. 过时事实 → 命令/约束/删除

**Before**

```markdown
- Node 18.17.0
- Python 3.11.4
- 代理地址 http://127.0.0.1:7890
- gh 已登录
```

**After**

```markdown
- Node 用 fnm 管理；版本以项目 `.nvmrc`/`.node-version` 为准。
- Python 用 uv；需要具体版本时读 `pyproject.toml`/`.python-version`。
- 访问 github.com 失败时，单次命令加 `HTTPS_PROXY=http://127.0.0.1:7890`；先直连，失败再加。
- 需要 gh 时先 `gh auth status`；未登录就问用户，不要假设。
```

---

## 8. 重复/近重复 → MERGE

**Before**（同 Agent 两个文件）

```markdown
# CLAUDE.md
- push 前必须确认

# .claude/rules/git.md
- 推送之前一定要让用户确认
```

**After**

保留一处 canonical（通常根文件或对应 rule），删另一处；如果两处服务不同加载场景，保留但标注来源，避免改一处漏一处。

**跨 Agent 不要这样合并**：如果 Claude 和 Codex 各自需要「push 前确认」，两份都留，语义一致即可；不要为了「只留一份」把规则搬到某个 Agent 读不到的地方。

---

## 9. 长篇教程 → skill/doc + 指针

**Before**：20 行部署步骤、完整 API 文档、逐文件目录树。

**After**

```markdown
- 部署流程见 `docs/deploy.md`；发版时按该文档执行。
```

多步流程放 skill；常驻文件只留路由和不变式。

---

## 10. 强调词过密 → 收敛

**Before**

```markdown
**重要：必须始终**使用工具。**绝对不要**编造。**务必**保持简洁。**永远**先思考。
```

**After**

```markdown
- 不确定的 API/路径先查证再使用。
```

强调只给最常被忽略的一两条；到处 IMPORTANT 等于没有重点。

---

## 11. 一刀切禁令 → 收窄

**Before**

```markdown
- 永远不要删除文件
```

**After**

```markdown
- 删除/覆盖用户文件前必须确认；临时构建产物可自行清理。
```

---

## 12. 人格/角色提示 → 删除

**Before**

```markdown
- 你是一位资深工程师
- 你非常注重代码质量
```

**After**

删除。模型不需要人格提示；写具体偏好/门禁即可。

---

## 13. 文件树/API 文档 → 删除或链接

**Before**：50 行目录树、完整接口字段表。

**After**

```markdown
- 架构与目录说明见 `docs/architecture.md`；接口契约见 `docs/openapi.yaml`。
```

项目可发现的内容不进全局文件。

---

## 14. 引用无触发条件 → 加「何时读」

**Before**

```markdown
- 参考 docs/testing.md
```

**After**

```markdown
- 改测试或排查 flaky 时，先读 `docs/testing.md` 的「夹具与超时」一节。
```

---

## 15. 机器专属事实 → 探测/附录

**Before**

```markdown
- 本机代理端口 7890
- 本机装了 gh
- 本机路径 C:/Users/Administrator/tools
```

**After**

```markdown
- 代理：先直连；失败时单次命令加 `HTTPS_PROXY=http://127.0.0.1:7890`（机器专属，换机器需核实）。
- 需要 gh 时先 `gh auth status`。
- 工具路径以实际安装为准；不要硬编码用户目录。
```

---

## 16. Agent 专属事实错配 → 回迁/改写

**Before**（Codex/Pi 文件里）

```markdown
- Claude Code 的 Bash 工具是 Git Bash，所以不要用 ls。
```

**After**（Codex/Pi）

删除；如果要写各自 Agent 的 Shell 事实，先查该 Agent 文档：

```markdown
- 本 Agent 的 shell 工具行为以当前版本为准；Windows 下优先 pwsh，不要假设 Unix 命令可用。
```

Claude 的专属事实只留在 Claude 文件/段落。

---

## MOVE 零信息损失协议

1. 选择目标位置，并判断是否可写：用户级规则文件/用户 skill/doc、对应 Agent 专属用户级段（可写）；项目 `AGENTS.md`/`CLAUDE.md`、hook/permission/sandbox、宿主配置（只建议，不写）。
2. **逐字**提取原文；不摘要、不改写、不删例子。
3. 可写目标：确认内容已写入，校验行数/链接，原文件用带触发条件的指针替换。
4. 只建议目标：输出逐字迁移块 + 目标建议；不写项目文件/配置，也不删用户级原文，直到用户确认项目侧已落地。
5. 报告里记录：原位置 → 目标位置（或建议目标）、行数、校验结果/未写入原因。

**不要把 MOVE 做成「压缩」**：压缩是 REWRITE，移动是位置变化；两者不要混。

---

## 不要改写的对象

- 个人偏好（语言、注释风格、commit 语言、是否 TDD）——可以 ASK，不要擅自改写。
- 领域规则（业务不变量、合规要求）——只做位置/措辞调整。
- 安全/授权门禁——可以具体化，不要删。
- 用户明确坚持的规则——保留，必要时加理由。

---

## 改写后自检

- [ ] 新文本有可观察触发条件。
- [ ] 没有新增未请求的规则。
- [ ] 没有把项目事实留在用户级。
- [ ] 没有把 Agent 专属事实复制到别的 Agent。
- [ ] 同一共享偏好语义一致，措辞可按 Agent 不同。
- [ ] `MOVE` 零信息损失。
- [ ] 强调词没有增加。
- [ ] 保留原编码/BOM/换行。