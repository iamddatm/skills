# Ask UI JSON protocol

## QuestionSet

Use UTF-8 JSON. Fields not listed here are ignored unless otherwise stated.

**ID 约束**：所有 `id` 字段（`sessionId`、`question.id`、`option.id`）必须为 3-128 个安全字符（以字母或数字开头，仅含字母、数字、`.`、`_`、`-`）。

```json
{
  "schemaVersion": "1.0",
  "sessionId": "optional-existing-session-id",
  "sessionTitle": "个人工作台需求确认收集",
  "sessionSummary": "收集个人工作台的目标、模块和交互需求",
  "roundNumber": 1,
  "title": "基础需求确认",
  "purpose": "确认工作台的核心目标",
  "basedOnRound": null,
  "wake": {
    "mode": "manual",
    "provider": null,
    "sessionRef": null,
    "cwd": null
  },
  "questions": []
}
```

The CLI generates `sessionId` and `roundNumber` when omitted. Reuse `sessionId` for follow-up rounds.

### Single choice

```json
{
  "id": "q001",
  "type": "single",
  "title": "首页结构",
  "description": "选择一种主要组织方式。",
  "required": true,
  "options": [
    {
      "id": "dashboard",
      "label": "仪表盘",
      "description": "集中展示核心状态"
    }
  ],
  "recommendedOptionIds": ["dashboard"],
  "recommendationReason": "更适合快速查看整体状态",
  "allowOther": true
}
```

### Multiple choice

```json
{
  "id": "q002",
  "type": "multiple",
  "title": "首期模块",
  "description": "选择首期必须具备的模块。",
  "required": true,
  "minSelections": 1,
  "maxSelections": 3,
  "options": [
    { "id": "tasks", "label": "任务", "description": "待办与进度" },
    { "id": "notes", "label": "笔记", "description": "知识沉淀" }
  ],
  "recommendedOptionIds": ["tasks"],
  "recommendationReason": "任务是工作台的主入口",
  "allowOther": true
}
```

### Free text

```json
{
  "id": "q003",
  "type": "text",
  "title": "成功标准",
  "description": "描述上线后的成功标准。",
  "required": true,
  "recommendedDraft": "每天可以在一个页面完成工作安排和回顾。",
  "recommendationReason": "可直接观察和验证",
  "multiline": true,
  "maxLength": 2000
}
```

## AnswerSet

```json
{
  "schemaVersion": "1.0",
  "submissionId": "submit-generated-id",
  "sessionId": "personal-workbench-a7k2",
  "roundNumber": 1,
  "submittedAt": "2026-08-10T15:30:00.000Z",
  "answers": [
    {
      "questionId": "q001",
      "selectedOptionIds": ["dashboard"],
      "text": "仪表盘需要支持自定义布局。",
      "supplementaryText": "希望首页优先展示今天的任务。"
    },
    {
      "questionId": "q003",
      "selectedOptionIds": [],
      "text": "每天使用至少两次。",
      "supplementaryText": ""
    }
  ]
}
```

`answers.json` becomes immutable after submission. Create a later Round for corrections.

**`text` 字段**：每个 answer 带一个可选文本字段（选择题最大 2000 字符；文本题受该题 `maxLength` 约束），含义由题型与 `__other__` 决定：

- 文本题：`text` 就是答案本身，参与 `required` / `maxLength` 校验；
- 选择题且选中 `__other__`：`text` 是自定义答案，计为一个选择；
- 选择题且未选中 `__other__`：`text` 不参与校验，不影响 required / 选项目数约束。

**`supplementaryText` 字段**：与主答案分离的可选补充说明，所有题型都有，界面上以可展开输入呈现，上限 2000 字符。它不改变已选答案，也不参与 required / 选项目数校验。

### Other option

When a choice question has `allowOther: true`, store the selected "其他" option
with the reserved id `__other__`. The custom answer text goes into `text`:

```json
{
  "questionId": "q002",
  "selectedOptionIds": ["__other__"],
  "text": "桌面通知",
  "supplementaryText": "仅在工作日提醒。"
}
```

选择题未选中 `__other__` 时没有“其他答案”，补充背景请写入 `supplementaryText`。

`__other__` is invalid when `allowOther` is false.

## Statuses

Session: `active`, `completed`, `cancelled`.

Round: `waiting_for_user`, `submitted`, `processed`.
