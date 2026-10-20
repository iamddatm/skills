#!/usr/bin/env node
// 审计脚本自测：正向 + 反向用例。零依赖，Node >= 20.12。
// 运行：node scripts/self-test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditFiles,
  detectAgent,
  findDeadReferences,
  findDuplicates,
  findPatternCandidates,
  findSecrets,
  findTopicConflicts,
  parseArgs,
  readTarget,
  splitLines,
} from './audit-instructions.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const auditScript = join(scriptDir, 'audit-instructions.mjs');
const tempRoot = mkdtempSync(join(tmpdir(), 'agent-instructions-optimizer-test-'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok ${passed + failed} - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok ${passed + failed} - ${name}`);
    console.log(String(error?.stack ?? error));
  }
}

function write(relative, content) {
  const full = join(tempRoot, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
  return full;
}

function options(overrides = {}) {
  return {
    scope: 'user',
    json: false,
    strict: false,
    checkPaths: true,
    warnLines: 200,
    color: false,
    ...overrides,
  };
}

// 1. 统计：CRLF + 中文 + BOM
test('readTarget 统计 CRLF/中文/无 BOM', () => {
  const file = write('stats/CLAUDE.md', '# 标题\r\n\r\n- 回复用简体中文\r\n');
  const target = readTarget(file);
  assert.equal(target.lines, 4);
  assert.equal(target.newline, 'crlf');
  assert.equal(target.bom, false);
  assert.equal(target.encoding, 'utf-8');
  assert.ok(target.approxTokens > 0);
});

// 2. 完全重复
test('findDuplicates 命中跨文件完全重复', () => {
  const a = write('dup/a/CLAUDE.md', '- push 前必须展示 diff 并等待用户确认\n');
  const b = write('dup/b/AGENTS.md', '- push 前必须展示 diff 并等待用户确认\n');
  const findings = findDuplicates([readTarget(a), readTarget(b)]);
  assert.ok(findings.some((finding) => finding.rule === 'duplicate-exact'));
});

// 3. 主题冲突：pnpm vs npm
test('findTopicConflicts 命中包管理器冲突', () => {
  const a = write('topic/a/CLAUDE.md', '- 使用 pnpm 安装依赖\n');
  const b = write('topic/b/AGENTS.md', '- 使用 npm 安装依赖\n');
  const findings = findTopicConflicts([readTarget(a), readTarget(b)]);
  assert.ok(findings.some((finding) => finding.rule === 'topic-conflict-candidate'));
});

// 4. 反向：同一句提到两个包管理器但没有偏好，不算冲突
test('findTopicConflicts 不把「npm 和 pnpm 都可以」当冲突', () => {
  const a = write('topic/c/CLAUDE.md', '- npm 和 pnpm 都可以\n');
  const b = write('topic/d/AGENTS.md', '- 使用 pnpm 安装依赖\n');
  const findings = findTopicConflicts([readTarget(a), readTarget(b)]);
  assert.equal(findings.filter((finding) => finding.rule === 'topic-conflict-candidate').length, 0);
});

// 5. 死路径
test('findDeadReferences 命中不存在的反引号路径', () => {
  const file = write('dead/CLAUDE.md', '- 配置见 `./missing-config.md`\n');
  const findings = findDeadReferences(readTarget(file), options());
  assert.ok(findings.some((finding) => finding.rule === 'dead-path'));
});

// 6. 死导入
test('findDeadReferences 命中不存在的 @import', () => {
  const file = write('import/CLAUDE.md', '@./missing-rules.md\n');
  const findings = findDeadReferences(readTarget(file), options());
  assert.ok(findings.some((finding) => finding.rule === 'dead-import'));
});

// 7. 密钥：命中且不回显
test('findSecrets 命中假密钥并脱敏', () => {
  const secret = 'sk-test-1234567890abcdef';
  const file = write('secret/CLAUDE.md', `- API key: ${secret}\n`);
  const findings = findSecrets(readTarget(file));
  assert.ok(findings.some((finding) => finding.rule === 'secret-pattern'));
  assert.ok(!JSON.stringify(findings).includes(secret));
});

// 8. 占位符 / 通用建议 / 含糊规则 / 空模板
test('findPatternCandidates 命中占位符、通用建议、含糊规则和空模板', () => {
  const file = write('patterns/CLAUDE.md', [
    '# 规则',
    '- TODO: 补充部署说明',
    '- 编写整洁、可维护的代码',
    '- 注意生产环境',
  ].join('\n'));
  const findings = findPatternCandidates(readTarget(file), options());
  assert.ok(findings.some((finding) => finding.rule === 'placeholder'));
  assert.ok(findings.some((finding) => finding.rule === 'generic-advice'));
  assert.ok(findings.some((finding) => finding.rule === 'vague-rule'));

  const empty = write('patterns/empty/AGENTS.md', '# 工作手册\n');
  const emptyFindings = findPatternCandidates(readTarget(empty), options());
  assert.ok(emptyFindings.some((finding) => finding.rule === 'empty-template'));
});

// 9. 反向：代码块内的内容不参与语义命中
test('代码块内的 @import / 通用建议不误报', () => {
  const file = write('fence/CLAUDE.md', [
    '# 示例',
    '```md',
    '@./missing-rules.md',
    '- 编写整洁、可维护的代码',
    '```',
  ].join('\n'));
  const target = readTarget(file);
  const dead = findDeadReferences(target, options());
  const patterns = findPatternCandidates(target, options());
  assert.equal(dead.filter((finding) => finding.rule === 'dead-import').length, 0);
  assert.equal(patterns.filter((finding) => finding.rule === 'generic-advice').length, 0);
});

// 10. JSON 结构
test('auditFiles 输出稳定 JSON 结构', () => {
  const file = write('json/CLAUDE.md', '- 回复用简体中文\n');
  const result = auditFiles([file], options());
  assert.equal(result.schemaVersion, 1);
  assert.ok(Array.isArray(result.targets));
  assert.ok(Array.isArray(result.findings));
  assert.equal(typeof result.summary.bySeverity.high, 'number');
  assert.equal(result.targets[0].agent, 'claude-code');
});

// 11. --warn-lines 0 关闭预算提示
test('--warn-lines 0 关闭 line-budget', () => {
  const file = write('budget/CLAUDE.md', `${'# 标题\n'.repeat(30)}`);
  const result = auditFiles([file], options({ warnLines: 0 }));
  assert.equal(result.findings.filter((finding) => finding.rule === 'line-budget').length, 0);
});

// 12. CLI --strict 命中 high 时退出 2，且不回显密钥
test('CLI --strict 命中密钥时退出 2 且不回显', () => {
  const secret = 'sk-test-1234567890abcdef';
  const file = write('cli/CLAUDE.md', `- API key: ${secret}\n`);
  const run = spawnSync(process.execPath, [auditScript, file, '--json', '--strict'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.ok(run.stdout.includes('secret-pattern'));
  assert.ok(!run.stdout.includes(secret));
  assert.ok(!run.stderr.includes(secret));
});

// 13. CLI 文件不存在：退出 1，stderr 含路径
test('CLI 文件不存在退出 1', () => {
  const missing = join(tempRoot, 'missing', 'CLAUDE.md');
  const run = spawnSync(process.execPath, [auditScript, missing], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes(missing));
});

// 14. CLI 非法参数：退出 1
test('CLI 非法参数退出 1', () => {
  const run = spawnSync(process.execPath, [auditScript, '--scope', 'nope'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes('非法 --scope'));
});

// 15. 检测 Agent 类型
test('detectAgent 识别常见路径', () => {
  assert.equal(detectAgent('/home/u/.claude/CLAUDE.md'), 'claude-code');
  assert.equal(detectAgent('/home/u/.codex/AGENTS.md'), 'codex');
  assert.equal(detectAgent('/home/u/.pi/agent/AGENTS.md'), 'pi');
  assert.equal(detectAgent('/home/u/.gemini/GEMINI.md'), 'gemini-cli');
});

// 16. splitLines 正确标记代码块
test('splitLines 标记代码块', () => {
  const lines = splitLines('# 标题\n```\n@missing\n```\n- 规则\n');
  assert.equal(lines[0].inCode, false);
  assert.equal(lines[2].inCode, true);
  assert.equal(lines[4].inCode, false);
});

// 17. parseArgs 解析
test('parseArgs 解析 scope/warn-lines/strict', () => {
  const parsed = parseArgs(['a.md', '--scope', 'project', '--warn-lines', '10', '--strict', '--json']);
  assert.equal(parsed.files[0], 'a.md');
  assert.equal(parsed.scope, 'project');
  assert.equal(parsed.warnLines, 10);
  assert.equal(parsed.strict, true);
  assert.equal(parsed.json, true);
});

// 18. 干净文件没有 high/medium
test('干净文件没有 high/medium 候选', () => {
  const file = write('clean/CLAUDE.md', [
    '# 全局偏好',
    '- 回复用简体中文；代码标识符用英文。',
    '- push 前必须展示 diff 并等待用户确认。',
    '- Node 用 fnm；Python 用 uv；版本以项目文件为准。',
  ].join('\n'));
  const result = auditFiles([file], options());
  assert.equal(result.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium').length, 0);
});

// 清理
rmSync(tempRoot, { recursive: true, force: true });

console.log('');
console.log(`# tests ${passed + failed}`);
console.log(`# pass ${passed}`);
console.log(`# fail ${failed}`);
if (failed > 0) process.exitCode = 1;