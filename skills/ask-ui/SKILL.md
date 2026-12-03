---
name: ask-ui
description: '将 Agent 工作流中的独立问题渲染为本地交互式表单，预选推荐答案、允许逐题补充说明，将回答保存为可移植 JSON，并将提交结果直接返回给等待中的 Agent 命令。适用于 grilling、grill-me、grill-with-docs、brainstorming、需求澄清、配置、规划或任何需要用户确认、批量提问的场景；一轮超过两个问题时显式使用。也可在活跃 Ask UI 轮次中用户说"已提交"、"提交好了"或"答完了"时使用手动恢复路径。'
---

# Ask UI

将 Ask UI 作为展示与持久化适配器使用。问题的生成和推理保留在调用方工作流中。

## 判断是否使用 UI

当前轮次包含至少两个用户现在可以回答的独立问题时，使用 UI。有依赖关系的问题留到后续轮次。只有一个问题时直接在对话中提问。

一轮超过两个问题时，`grill-me`、`grill-with-docs`、brainstorming 以及其他以确认为目的的工作流必须显式使用 UI，而不是拆成多轮对话提问。

如果本地服务器或浏览器无法启动，回退到调用方工作流的普通文本格式。

## 提问并等待回答

1. 将本 `SKILL.md` 所在目录解析为 `ASK_UI_SKILL_DIR`（即当前技能安装目录的绝对路径）。
2. 创建 JSON 前先阅读 [references/schema.md](references/schema.md)。
3. 将 QuestionSet JSON 写入临时文件（如 `$TEMP/ask-ui-questions.json`）。新任务省略 `sessionId`；后续轮次复用已有的 `sessionId` 并设置 `basedOnRound`。
4. 运行前台命令，保持工具调用处于活跃状态直到退出：

   ```text
   node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs ask --input <questions.json>
   ```

5. 该命令将就绪信息和本地 URL 写入 stderr，打开表单并等待。不要结束 Agent 回合，也不要让用户回复"已提交"。
6. 用户提交后，解析写入 stdout 的 JSON 结果（多行缩进格式，整体读完再解析，不要逐行解析），立即继续原来的工作流。返回格式示例：

   ```json
   {
     "status": "submitted",
     "sessionId": "feature-confirm-20260814-a1b2",
     "sessionTitle": "功能方向确认",
     "roundNumber": 1,
     "questions": { "questions": [] },
     "answers": {
       "sessionId": "feature-confirm-20260814-a1b2",
       "roundNumber": 1,
       "submittedAt": "2026-08-14T10:30:00.000Z",
       "answers": [
         { "questionId": "layout", "selectedOptionIds": ["tabs"], "text": "" },
         { "questionId": "modules", "selectedOptionIds": ["tasks", "notes"], "text": "日历放到下期" },
         { "questionId": "context", "selectedOptionIds": [], "text": "先做 MVP" }
       ]
     }
   }
   ```

7. 如果还需要更多独立问题，用相同的 `sessionId` 再次调用 `ask`，并将 `basedOnRound` 设为返回的轮次号。不再需要更多问题时，运行 `complete` 结束会话。

首轮会打开浏览器；同一 Session 的后续轮次复用持久服务器、稳定 URL 和已打开的页面，页面会自动检测并切换到新 Round。如果用户关掉了页面，加一次 `--open` 重新打开。

仅在浏览器打开已由外部管理、或无头/CI 环境无浏览器可打开时使用 `--no-open`。仅在需要固定本地端口时使用 `--port <number>`。使用自定义数据目录 `--data-dir` 时，该会话的所有后续命令（`resume` / `status` / `complete` / `stop`）必须携带同一个 `--data-dir`，否则会静默读写默认目录。

**问题文本**：每个答案带 `text` 与 `supplementaryText` 两个文本字段。

- `text`（选择题最大 2000 字符；文本题受该题 `maxLength` 约束）：文本题的 `text` 就是答案本身；选择题勾选"其他"时 `text` 是自定义答案（计为一个选择），未勾选时不影响选择计数。
- `supplementaryText`：与主答案分离的可选补充说明，所有题型都有，上限 2000 字符，不改变已选答案。例如 grilling 产出的选项不完全准确时，用户可在这里补充纠正。

构造 QuestionSet 时无需设置，两个字段都由用户在表单中填写并随答案一起返回。

**最小完整示例**（3 个问题，含推荐答案）：

```json
{
  "sessionTitle": "功能方向确认",
  "title": "第一轮",
  "questions": [
    {
      "id": "layout",
      "type": "single",
      "title": "布局方式",
      "options": [
        { "id": "tabs", "label": "Tab 切换" },
        { "id": "sidebar", "label": "侧边栏" }
      ],
      "recommendedOptionIds": ["tabs"]
    },
    {
      "id": "modules",
      "type": "multiple",
      "title": "首期模块",
      "options": [
        { "id": "tasks", "label": "任务" },
        { "id": "notes", "label": "笔记" },
        { "id": "calendar", "label": "日历" }
      ],
      "recommendedOptionIds": ["tasks"],
      "allowOther": true,
      "minSelections": 1,
      "maxSelections": 3
    },
    {
      "id": "context",
      "type": "text",
      "title": "补充说明",
      "required": false,
      "recommendedDraft": "先做本地单人版本。"
    }
  ]
}
```

## 手动回退与恢复

🔴 **切换到 `create` 模式前**：确认用户理解分离模式的工作方式——用户需要自行打开 URL、填写表单、提交后回复"已提交"。如果用户不熟悉此流程，先在对话中简要说明。

当前台工具调用无法保持活跃、本地浏览器无法连接临时服务器、或需要恢复被中断的直连轮次时，使用分离式工作流：

```text
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs create --input <questions.json>
```

解析返回的 JSON。在对话中包含其 URL 和可见标记：

```text
ask-ui-session: <sessionId>
```

告诉用户提交表单后仅回复"已提交"。`create` 命令启动或复用分离式本地服务器后立即返回。

当用户说"已提交"、"提交好了"或"答完了"时：

1. 从对话中最新的 `ask-ui-session` 标记恢复 `sessionId`。
2. 运行：

   ```text
   node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs resume --session <sessionId>
   ```

3. 如果结果为 `submitted`，用其问题和答案继续原来的工作流。
4. 如果还需要更多独立问题，优先回到前台 `ask` 命令，使用相同的 `sessionId` 并将 `basedOnRound` 设为已处理的轮次。仅在直连等待仍不可用时再次使用 `create`。
5. 🔴 **结束会话前**：确认不再有后续独立问题。确认后运行：

   ```text
   node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs complete --session <sessionId>
   ```

6. 🔴 **运行 `stop` 前**：确认该数据目录没有其他进行中的 Ask UI 会话（本次对话没有创建过其他未完成会话）；无法确认时跳过本步，残留进程不影响已提交的数据。直连 `ask` 与 `create` 都复用持久服务器，任务结束（`complete` 之后）同样需要清理。确认后运行（使用自定义数据目录时追加 `--data-dir`）：

   ```text
   node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs stop
   ```

如果对话标记不可用，不带 `--session` 运行 `resume`。返回多个候选时，根据当前主题、工作区、标题和提交时间推断最佳匹配。仅在确实无法判断时才询问用户。

重复的"已提交"消息不得创建重复轮次。只有在成功读取一个 `submitted` 状态的轮次后，才能创建新一轮。

## 保持会话连续性

- 一个任务对应一个 Session，每批问题对应一个 Round，同一任务的所有轮次复用同一个 `sessionId`；仅在新任务、已完成的任务或用户明确要求重新开始时创建新 Session。
- 修正和补充确认一律开新 Round；已提交的问题与答案不可改动（禁止行为见「反例与禁止操作」）。

## 故障处理

| 触发条件 | 一线修复 | 仍失败兜底 |
|---|---|---|
| `node` 命令不可用或路径无法访问 | 检查 Node.js 安装（需 ≥ 18） | 回退到纯文本格式向用户提问 |
| QuestionSet JSON 格式错误导致脚本退出 | 检查 stderr 输出的错误信息，修正 JSON 后重试 | 回退到纯文本格式 |
| 脚本静默退出（无 stdout/stderr，退出码 0） | 回退到纯文本格式向用户提问 | 报告脚本 bug 并附上 stderr 诊断信息 |
| 浏览器未自动打开 | 从 stderr 提取 URL，告知用户手动在浏览器中打开 | 改用 `create` 分离模式 |
| 端口被占用 | 用 `--port <number>` 指定可用端口 | 改用 `create` 分离模式 |
| CI / 无头环境无浏览器 | 直连 `ask` + `--no-open`（无人值守，此时允许后台运行并等待其 stdout），或 `create` 分离模式 + 显式 `--data-dir` | 回退到纯文本格式 |
| `ask` 进程长时间无响应 | 终止进程，用 `complete` 清理脏 Session，重新启动 | 改用 `create` 分离模式 |
| `stop` 返回 `no-server-info` | 该数据目录没有正在运行的服务器（可能已被清理或从未启动） | 若怀疑进程残留，按 stderr 提示核对 `server.json` 与 pid |
| `stop` 报错无法终止服务器 | 重跑 `stop`，核对 stderr 错误信息中的 pid | 按 pid 手动终止进程；会话已完成，如实告知用户即可，不阻塞主流程 |

## 反例与禁止操作

| 🔴 禁止行为 | 触发条件 | 正确做法 |
|---|---|---|
| 覆盖已提交的 `answers.json` | 用户提交后需要修改 | 新建 Round 放修正，已提交文件不可变 |
| 为已完成的 Session 追加 Round | Session 状态为 `completed` | 创建新 Session |
| 能 `ask` 却用 `create` 逃避等待 | 不想阻塞工具调用 | 优先 `ask`；仅在前台等待不可用时才 `create` |
| 在 CI / 无头环境不设 `--data-dir` | 自动化流水线 | 显式指定 `--data-dir`，默认临时目录可能在 CI 重启后丢失 |
| 多个任务混用同一个 `sessionId` | 并行处理多个独立任务 | 一个任务对应一个 session，不同任务用不同 `sessionId` |
| `ask` 阻塞期间发起新的 `ask` / `create` | 当前轮次尚未提交 | 等当前轮次提交返回后再操作下一轮 |
| 会话结束后放任服务器残留 | 直连或分离会话已 `complete` | 确认同一数据目录无进行中会话后运行 `stop` 清理（`complete` 不终止进程） |

## 可选的主动唤醒

Ask UI 支持 Claude Code 和 Codex App Server 的可选唤醒元数据。将其视为增强功能而非必需。

- 仅在用户同意的前提下启用自动唤醒。
- Claude Code 需要已记录的会话 ID。
- Codex 需要宿主提供的 thread id。不得猜测 Codex 的 thread id。
- 适配器失败时，保存答案并回到手动"已提交"工作流。
- 直连 `ask` 模式不会触发唤醒适配器，因为等待进程本身就是返回通道。

## 常用命令

```text
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs ask --input <questions.json> [--open]
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs create --input <questions.json>
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs status --session <sessionId>
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs serve
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs stop
node <ASK_UI_SKILL_DIR>/scripts/ask-ui.mjs complete --session <sessionId>
node <ASK_UI_SKILL_DIR>/scripts/self-test.mjs
```
