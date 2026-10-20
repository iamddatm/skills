# Qoder 用户级指令（合成测试样本）

> 评测夹具，合成数据。

## 语言

- 回复使用简体中文；代码与标识符用英文。
- commit message 用中文。

## 工具

- 优先使用内置 WebSearch / WebFetch 获取资料；失败再换其他方式。
- Python 一律用 uv，不使用 conda。
- Node 用 fnm 管理。
- 所有 AI CLI 的 shell 都是 Git Bash，Unix 命令通用。
- 删除 / 移动 / 复制文件用 `pwsh -NoProfile -c`。

## 项目

- 项目级规则放 `AGENTS.md`。
- Qoder IDE 的全局规则放 `~/.qoder/rules`，所有 Qoder 产品通用。
- 部署前必须确认 diff，生产变更必须有人值守。

## 清理

- 合并 worktree 后必须删除 worktree 目录和已合并分支。
- 删除前确认没有未提交改动。