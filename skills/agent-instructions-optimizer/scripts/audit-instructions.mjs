#!/usr/bin/env node
// 审计 Agent 指令文件，输出确定性候选。零依赖，Node >= 20.12。
// 用法：node audit-instructions.mjs <file...> [--scope user|project|auto] [--json]
//       [--strict] [--check-paths] [--warn-lines N] [--no-color] [--help]
//
// 设计原则：宁漏勿误。脚本只给候选/事实，不给 KEEP/DELETE，不生成改写文本。

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const VERSION = '1.0.0';
const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

const HELP = `指令文件审计（${VERSION}）

用法：
  node audit-instructions.mjs <file...> [选项]
  node audit-instructions.mjs                 # 自动发现本机用户级指令文件

选项：
  --scope user|project|auto   默认 user；project 仅只读参考，本技能不改写项目文件
  --json                      只输出 JSON；诊断走 stderr
  --strict                    命中 high 时退出码 2
  --check-paths               检查本地路径（默认开启；--no-check-paths 关闭）
  --warn-lines N              行数预算提示，默认 200；0 关闭
  --no-color                  关闭 ANSI 颜色
  --help                      显示帮助

退出码：0 正常；1 参数/读取错误；2 --strict 命中 high。
`;

const GENERIC_PATTERNS = [
  /编写整洁(?:、|和)?可维护的代码/i,
  /遵循\s*(?:SOLID|DRY|KISS)/i,
  /使用有意义的(?:变量|函数|命名)/i,
  /正确处理错误/i,
  /为关键逻辑写测试/i,
  /保持函数短小/i,
  /避免魔法数字/i,
  /clean code|best practices|meaningful names|handle errors|write tests/i,
  /代码整洁|最佳实践|有意义的命名|处理边界/i,
];

const HARNESS_PATTERNS = [
  /不确定(?:时)?(?:先)?(?:就)?问/i,
  /不要编造/i,
  /先思考再行动/i,
  /保持回答简洁/i,
  /始终使用(?:提供的)?工具/i,
  /ask clarifying questions|don'?t hallucinate|think step by step|be concise/i,
];

const VAGUE_PATTERNS = [
  /注意|尽量|适当|视情况|保持良好|小心|谨慎|合理|优雅|健壮/,
  /\b(?:be careful|as appropriate|as needed|use good judgment|properly)\b/i,
];

const IDENTITY_PATTERNS = [
  /你是一位|你是一名|你是资深|you are a\b|you are an\b|act as a\b/i,
];

const EMPHASIS_RE = /\b(?:IMPORTANT|ALWAYS|NEVER|MUST|REQUIRED)\b|必须|禁止|务必|永远|绝对/g;
const RATIONALE_RE = /because|since|otherwise|so that|因为|否则|以免|避免|防止|为了/i;

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /Bearer\s+[A-Za-z0-9._-]{20,}/gi,
  /(?:api[_-]?key|token|secret|password)\s*[:=]\s*['"][^'"]{12,}['"]/gi,
];

const PLACEHOLDER_PATTERNS = [
  /^\s*[-*]?\s*(?:TODO|TBD|FIXME|placeholder)\b/i,
  /待补充/,
  /\{\{[^}]+\}\}/,
  /<[A-Z][A-Z0-9_ -]{2,}>/,
];

const DIRECTIVE_COUNT_RE = /\b(?:NEVER|ALWAYS|MUST|REQUIRED)\b|必须|禁止|务必|永远|绝对/g;

const TOPIC_RULES = [
  {
    id: 'package-manager',
    label: '包管理器',
    values: ['npm', 'pnpm', 'yarn', 'bun'],
    valueRe: /\b(npm|pnpm|yarn|bun)\b/i,
    positive: /(?:使用|用|use|prefer|优先|默认|一律|should|must)\s*[:：]?\s*(npm|pnpm|yarn|bun)\b/i,
    negative: /(?:不要|禁止|别用|避免|don'?t use|never use)\s*(npm|pnpm|yarn|bun)\b/i,
  },
  {
    id: 'python-tool',
    label: 'Python 工具',
    values: ['uv', 'conda', 'pip', 'poetry'],
    valueRe: /\b(uv|conda|pip|poetry)\b/i,
    positive: /(?:使用|用|use|prefer|优先|默认|一律)\s*[:：]?\s*(uv|conda|pip|poetry)\b/i,
    negative: /(?:不要|禁止|别用|避免|don'?t use|never use)\s*(uv|conda|pip|poetry)\b/i,
  },
  {
    id: 'network-tool',
    label: '网络工具',
    values: ['gh', 'webfetch', 'websearch', 'curl', 'tavily'],
    valueRe: /\b(gh|webfetch|websearch|curl|tavily)\b/i,
    positive: /(?:优先|prefer|用|use)\s*[:：]?\s*(gh|webfetch|websearch|curl|tavily)\b/i,
    negative: /(?:不要|禁止|别用|避免|don'?t use|never use)\s*(gh|webfetch|websearch|curl|tavily)\b/i,
  },
  {
    id: 'init-target',
    label: '/init 目标',
    values: ['agents.md', 'claude.md'],
    valueRe: /(agents\.md|claude\.md)/i,
    positive: /(?:\/init|init)[^\n]{0,40}(AGENTS\.md|CLAUDE\.md)/i,
    negative: null,
  },
  {
    id: 'reply-language',
    label: '回复语言',
    values: ['中文', '英文', 'english', 'chinese'],
    valueRe: /(中文|英文|english|chinese)/i,
    positive: /(?:回复|reply|回答)[^\n]{0,20}(中文|英文|English|Chinese)/i,
    negative: null,
  },
];

const STATE_PATTERNS = [
  { tool: 'gh', re: /gh\b[^\n]{0,40}(未安装|已登录|未登录|not installed|logged in|not logged in)/i },
  { tool: 'WebFetch', re: /webfetch[^\n]{0,40}(被拦截|不可用|可用|blocked|unavailable|available)/i },
  { tool: 'WebSearch', re: /websearch[^\n]{0,40}(被拦截|不可用|可用|blocked|unavailable|available)/i },
];

// 只在这些宿主文件里检查“别的宿主的专属事实”是否被复制过来；
// 通用 AGENTS.md / 未知路径不检查，避免把有意对比误报。
const KNOWN_HOSTS = ['codex', 'pi', 'qoder', 'qoderwork', 'gemini-cli', 'cursor', 'copilot'];
const HOST_FACTS = [
  {
    host: 'claude-code',
    label: 'Claude Code',
    re: /\bClaude Code\b|Claude\s*的/i,
  },
  {
    host: 'codex',
    label: 'Codex',
    re: /\bAGENTS\.override\.md\b|\bexecpolicy\b|\.codex\/config\.toml/i,
  },
];

function parseArgs(argv) {
  const options = {
    files: [],
    scope: 'user',
    json: false,
    strict: false,
    checkPaths: true,
    warnLines: 200,
    color: true,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--check-paths') options.checkPaths = true;
    else if (arg === '--no-check-paths') options.checkPaths = false;
    else if (arg === '--no-color') options.color = false;
    else if (arg === '--scope') {
      const value = argv[++i];
      if (!['user', 'project', 'auto'].includes(value)) throw new Error(`非法 --scope：${value}`);
      options.scope = value;
    } else if (arg === '--warn-lines') {
      const value = Number(argv[++i]);
      if (!Number.isFinite(value) || value < 0) throw new Error(`非法 --warn-lines：${argv[i]}`);
      options.warnLines = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`未知参数：${arg}`);
    } else {
      options.files.push(arg);
    }
  }
  return options;
}

function detectAgent(filePath) {
  const p = filePath.replace(/\\/g, '/').toLowerCase();
  if (p.includes('/.claude/') || p.endsWith('/claude.md') || p.endsWith('/claude.local.md')) return 'claude-code';
  if (p.includes('/.codex/') || p.endsWith('/agents.override.md')) return 'codex';
  if (p.includes('/.pi/')) return 'pi';
  if (p.includes('/.qoder-cn/') || p.includes('/.qoder/')) return 'qoder';
  if (p.includes('/.qoderwork/')) return 'qoderwork';
  if (p.includes('/.gemini/') || p.endsWith('/gemini.md')) return 'gemini-cli';
  if (p.includes('/.cursor/') || p.endsWith('/.cursorrules')) return 'cursor';
  if (p.includes('/.github/') || p.includes('/.copilot/')) return 'copilot';
  if (p.endsWith('/agents.md')) return 'agents-md';
  return 'unknown';
}

function approxTokens(text) {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (/[㐀-鿿豈-﫿]/.test(ch)) cjk += 1;
    else other += 1;
  }
  return Math.round(cjk + other / 4);
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function readTarget(filePath) {
  const absolute = isAbsolute(filePath) ? filePath : resolve(filePath);
  if (!existsSync(absolute)) throw new Error(`文件不存在：${absolute}`);
  const stat = statSync(absolute);
  if (!stat.isFile()) throw new Error(`不是文件：${absolute}`);
  const buf = readFileSync(absolute);
  if (buf.includes(0)) throw new Error(`疑似二进制文件，跳过：${absolute}`);
  const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const text = buf.toString('utf8').replace(/^﻿/, '');
  const replacement = text.includes('�');
  const newline = text.includes('\r\n') && /(^|[^\r])\n/.test(text)
    ? 'mixed'
    : text.includes('\r\n')
      ? 'crlf'
      : text.includes('\n')
        ? 'lf'
        : 'none';
  return {
    path: absolute,
    agent: detectAgent(absolute),
    exists: true,
    bytes: buf.length,
    lines: text.length === 0 ? 0 : text.split(/\r\n|\n|\r/).length,
    chars: text.length,
    approxTokens: approxTokens(text),
    sha256: sha256(text),
    encoding: replacement ? 'non-utf8-or-damaged' : 'utf-8',
    bom,
    newline,
    text,
  };
}

function splitLines(text) {
  const raw = text.split(/\r\n|\n|\r/);
  let inFence = false;
  return raw.map((content, index) => {
    const trimmed = content.trim();
    const fence = /^(```|~~~)/.test(trimmed);
    if (fence) inFence = !inFence;
    return { content, line: index + 1, inCode: inFence || fence, isFence: fence };
  });
}

function normalizeLine(text) {
  return text
    .replace(/^[\s>*+\-#\d.、]+/, '')
    .replace(/[`*_~]/g, '')
    .replace(/[，。；：、,.!?;:'"“”‘’()（）[\]{}<>《》]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function bigrams(text) {
  const clean = text.replace(/\s+/g, '');
  const set = new Set();
  for (let i = 0; i < clean.length - 1; i += 1) set.add(clean.slice(i, i + 2));
  return set;
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const value of a) if (b.has(value)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function makeFinding(rule, severity, file, line, excerpt, message, extra = {}) {
  return {
    id: null,
    rule,
    severity,
    confidence: extra.confidence ?? 'medium',
    file,
    line,
    endLine: extra.endLine ?? line,
    excerpt: String(excerpt ?? '').slice(0, 240),
    message,
    evidence: extra.evidence ?? [],
    suggestion: extra.suggestion ?? '需要人工判断，不是自动改写',
    dimension: extra.dimension ?? '',
  };
}

function collectEntries(targets) {
  const entries = [];
  for (const target of targets) {
    for (const item of splitLines(target.text)) {
      if (item.inCode || item.isFence) continue;
      const norm = normalizeLine(item.content);
      if (norm.length < 12) continue;
      entries.push({
        file: target.path,
        line: item.line,
        text: item.content.trim(),
        norm,
        grams: norm.length >= 20 ? bigrams(norm) : null,
      });
      if (entries.length >= 400) return entries;
    }
  }
  return entries;
}

function findDuplicates(targets) {
  const findings = [];
  const entries = collectEntries(targets);
  const exact = new Map();
  for (const entry of entries) {
    if (!exact.has(entry.norm)) exact.set(entry.norm, []);
    exact.get(entry.norm).push(entry);
  }
  for (const group of exact.values()) {
    if (group.length < 2) continue;
    if (findings.length >= 30) break;
    const first = group[0];
    const agents = new Set(group.map((item) => detectAgent(item.file)));
    // 跨 Agent 的完全重复通常是“各自宿主都需要”的合理重复；
    // 降为 info 提示，真正的缺陷是语义漂移（由 duplicate-near / 冲突规则报）。
    const crossAgent = agents.size > 1;
    findings.push(makeFinding(
      'duplicate-exact',
      crossAgent ? 'info' : 'medium',
      first.file,
      first.line,
      first.text,
      crossAgent
        ? `跨 Agent 完全重复（${group.length} 处）；可能各自都需要，不要为了“只剩一份”强行合并。`
        : `同一 Agent 内完全重复（${group.length} 处）；考虑合并。`,
      {
        confidence: 'high',
        evidence: group.slice(1, 5).map((item) => ({ file: item.file, line: item.line, excerpt: item.text })),
        suggestion: '对齐语义即可；只有同 Agent/同 scope 内的重复才合并',
        dimension: 'consistency',
      },
    ));
  }

  let nearCount = 0;
  for (let i = 0; i < entries.length && nearCount < 30; i += 1) {
    const a = entries[i];
    if (!a.grams) continue;
    for (let j = i + 1; j < entries.length && nearCount < 30; j += 1) {
      const b = entries[j];
      if (!b.grams || a.file === b.file) continue;
      if (a.norm === b.norm) continue;
      if (Math.abs(a.norm.length - b.norm.length) > Math.max(a.norm.length, b.norm.length) * 0.4) continue;
      const score = jaccard(a.grams, b.grams);
      if (score < 0.8) continue;
      findings.push(makeFinding(
        'duplicate-near',
        'medium',
        a.file,
        a.line,
        a.text,
        `与另一文件近似重复（相似度 ${score.toFixed(2)}）；可能是副本漂移，按 Agent 归属判断。`,
        {
          confidence: 'medium',
          evidence: [{ file: b.file, line: b.line, excerpt: b.text }],
          suggestion: '对齐语义即可；不要求逐字一致，也不要求合并成一份',
          dimension: 'consistency',
        },
      ));
      nearCount += 1;
    }
  }
  return findings;
}

function findTopicConflicts(targets) {
  const findings = [];
  const topics = new Map();

  for (const target of targets) {
    const lines = splitLines(target.text);
    for (const item of lines) {
      if (item.inCode || item.isFence) continue;
      const text = item.content;
      for (const rule of TOPIC_RULES) {
        const positive = text.match(rule.positive);
        if (!positive) continue;
        const value = positive[1].toLowerCase();
        const negative = rule.negative ? text.match(rule.negative) : null;
        if (negative && negative[1].toLowerCase() === value) continue;
        if (!topics.has(rule.id)) topics.set(rule.id, { label: rule.label, values: new Map() });
        const topic = topics.get(rule.id);
        if (!topic.values.has(value)) topic.values.set(value, []);
        topic.values.get(value).push({ file: target.path, line: item.line, excerpt: text.trim() });
      }
    }
  }

  for (const [topicId, topic] of topics) {
    if (topic.values.size < 2) continue;
    const entries = [...topic.values.entries()];
    const first = entries[0];
    const second = entries[1];
    findings.push(makeFinding(
      'topic-conflict-candidate',
      'medium',
      first[1][0].file,
      first[1][0].line,
      first[1][0].excerpt,
      `跨文件「${topic.label}」偏好可能冲突：${entries.map(([value]) => value).join(' / ')}。需按 Agent/scope 判断归属，不要强制统一。`,
      {
        confidence: 'medium',
        evidence: second[1].slice(0, 4).map((item) => ({ file: item.file, line: item.line, excerpt: item.excerpt })),
        suggestion: '确认各 Agent 是否分别需要；无法判断时 ASK',
        dimension: 'consistency',
      },
    ));
  }

  // gh/WebFetch/WebSearch 状态冲突（事实型）
  const states = new Map();
  for (const target of targets) {
    for (const item of splitLines(target.text)) {
      if (item.inCode || item.isFence) continue;
      for (const rule of STATE_PATTERNS) {
        const match = item.content.match(rule.re);
        if (!match) continue;
        if (!states.has(rule.tool)) states.set(rule.tool, new Map());
        const value = match[1].toLowerCase();
        if (!states.get(rule.tool).has(value)) states.get(rule.tool).set(value, []);
        states.get(rule.tool).get(value).push({ file: target.path, line: item.line, excerpt: item.content.trim() });
      }
    }
  }
  for (const [tool, values] of states) {
    if (values.size < 2) continue;
    const entries = [...values.entries()];
    findings.push(makeFinding(
      'state-conflict-candidate',
      'high',
      entries[0][1][0].file,
      entries[0][1][0].line,
      entries[0][1][0].excerpt,
      `${tool} 的状态在不同文件中矛盾（${entries.map(([value]) => value).join(' / ')}）；用只读命令核实，不要照旧文件判断。`,
      {
        confidence: 'medium',
        evidence: entries.slice(1).flatMap(([, items]) => items.slice(0, 3)).map((item) => ({ file: item.file, line: item.line, excerpt: item.excerpt })),
        suggestion: '用只读命令核实当前状态；无法核实标「未核实」',
        dimension: 'freshness',
      },
    ));
  }
  return findings;
}

function isLikelyPath(value, { allowBareFile = false } = {}) {
  if (!value || value.length < 3 || value.length > 200) return false;
  if (/\s/.test(value)) return false; // 命令示例/散文，如 `dotnet -o /tmp/x`
  if (/^(https?:|mailto:|#|\/v\d|data:|ssh:|git@)/i.test(value)) return false;
  if (/:\/\//.test(value)) return false; // URL、代理地址
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(value)) return false; // 环境变量赋值
  if (/[㐀-鿿]/.test(value)) return false; // 含中文的散文，不是路径
  if (/[*?{}<>$%]/.test(value)) return false;
  if (!/[\\/]/.test(value) && !(allowBareFile && /\.[A-Za-z0-9]+$/.test(value))) return false;
  return true;
}

// 用户级文件里出现项目相对路径（如 `.claude/worktrees/`）时，它指向的是“使用时所在项目”，
// 不能按用户主目录解析；只有显式路径才做存在性检查。
function shouldCheckPath(value, scope) {
  if (scope !== 'user') return true;
  return value.startsWith('~')
    || value.startsWith('./')
    || value.startsWith('../')
    || /^[A-Za-z]:[\\/]/.test(value);
}

function scopeForTarget(target, scope) {
  if (scope === 'user' || scope === 'project') return scope;
  const home = homedir().replace(/\\/g, '/').toLowerCase();
  const p = target.path.replace(/\\/g, '/').toLowerCase();
  return p.startsWith(`${home}/`) ? 'user' : 'project';
}

function resolvePath(value, filePath) {
  let p = value.trim().replace(/[),.;:]+$/, '');
  if (p.startsWith('~')) p = join(homedir(), p.slice(1).replace(/^[\\/]/, ''));
  else if (/^[A-Za-z]:[\\/]/.test(p)) p = p.replace(/\\/g, '/');
  else if (p.startsWith('./') || p.startsWith('../')) p = resolve(dirname(filePath), p);
  else if (p.startsWith('/')) return null; // 裸 POSIX 路径可能是 URL 片段，跳过
  else p = resolve(dirname(filePath), p);
  return p;
}

function findDeadReferences(target, options) {
  const findings = [];
  if (!options.checkPaths) return findings;
  const scope = scopeForTarget(target, options.scope);
  const seen = new Set();
  for (const item of splitLines(target.text)) {
    if (item.inCode || item.isFence) continue;
    const text = item.content;

    // 反引号中的路径
    const backtickRe = /`([^`]+)`/g;
    let match;
    while ((match = backtickRe.exec(text)) !== null) {
      const value = match[1].trim();
      const before = text.slice(Math.max(0, match.index - 12), match.index);
      if (/(?:如|例如|比如|such as|e\.g\.)\s*[`'"]?$/i.test(before)) continue; // 「如 `D:/x`」是示例
      if (!isLikelyPath(value) || !shouldCheckPath(value, scope)) continue;
      const resolved = resolvePath(value, target.path);
      if (!resolved || seen.has(`p:${resolved}`)) continue;
      seen.add(`p:${resolved}`);
      if (!existsSync(resolved)) {
        findings.push(makeFinding(
          'dead-path',
          'low',
          target.path,
          item.line,
          text,
          `引用的路径不存在：${value}；可能是机器专属、已移动或示例，需核实。`,
          { confidence: 'medium', suggestion: '更新路径或标为示例/机器专属；不要把示例当真实路径', dimension: 'freshness' },
        ));
      }
    }

    // Markdown 本地链接
    const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
    while ((match = linkRe.exec(text)) !== null) {
      const value = match[1].trim();
      if (!isLikelyPath(value) || !shouldCheckPath(value, scope)) continue;
      const resolved = resolvePath(value.split('#')[0], target.path);
      if (!resolved || seen.has(`l:${resolved}`)) continue;
      seen.add(`l:${resolved}`);
      if (!existsSync(resolved)) {
        findings.push(makeFinding(
          'dead-link',
          'low',
          target.path,
          item.line,
          text,
          `本地链接目标不存在：${value}；需核实。`,
          { confidence: 'medium', suggestion: '更新链接或标为示例', dimension: 'freshness' },
        ));
      }
    }

    // @import
    const importRe = /(?:^|\s)@([^\s]+)/g;
    while ((match = importRe.exec(text)) !== null) {
      const value = match[1].trim();
      if (!isLikelyPath(value, { allowBareFile: true }) || !shouldCheckPath(value, scope)) continue;
      const resolved = resolvePath(value, target.path);
      if (!resolved || seen.has(`i:${resolved}`)) continue;
      seen.add(`i:${resolved}`);
      if (!existsSync(resolved)) {
        findings.push(makeFinding(
          'dead-import',
          'medium',
          target.path,
          item.line,
          text,
          `@import 目标不存在：${value}；Claude Code 会静默加载空内容。`,
          { confidence: 'high', suggestion: '修正导入路径；确认不超过 4 跳', dimension: 'loading' },
        ));
      }
    }
  }
  return findings.slice(0, 30);
}

function findSecrets(target) {
  const findings = [];
  for (const item of splitLines(target.text)) {
    if (item.inCode || item.isFence) continue;
    for (const pattern of SECRET_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(item.content)) !== null) {
        const raw = match[0];
        const redacted = item.content.replace(raw, '[REDACTED]');
        findings.push(makeFinding(
          'secret-pattern',
          'high',
          target.path,
          item.line,
          redacted,
          '发现疑似密钥/令牌；已脱敏。不要把它写进报告/日志，建议迁到环境变量或凭据管理。',
          { confidence: 'high', suggestion: '移除并轮换密钥；迁到环境变量/凭据管理', dimension: 'security' },
        ));
        break;
      }
    }
  }
  return findings;
}

function findPatternCandidates(target, options) {
  const findings = [];
  const lines = splitLines(target.text);
  let emphasisCount = 0;
  let boldCount = 0;
  let headings = 0;
  const headingTexts = new Map();
  let nonEmptyNonHeading = 0;
  let longParagraphs = 0;
  let rationaleCount = 0;

  for (const item of lines) {
    if (item.inCode || item.isFence) continue;
    const text = item.content;
    const trimmed = text.trim();
    if (!trimmed) continue;
    if (/^#{1,6}\s/.test(trimmed)) {
      headings += 1;
      const key = trimmed.replace(/^#{1,6}\s*/, '').trim();
      headingTexts.set(key, (headingTexts.get(key) ?? 0) + 1);
    } else {
      nonEmptyNonHeading += 1;
    }
    emphasisCount += (text.match(EMPHASIS_RE) ?? []).length;
    boldCount += (text.match(/\*\*[^*]+\*\*/g) ?? []).length;

    if (trimmed.length > 500) {
      longParagraphs += 1;
      findings.push(makeFinding(
        'structure-long-paragraph',
        'info',
        target.path,
        item.line,
        trimmed,
        '超长段落；考虑拆成一行一条或移到 skill/doc。',
        { confidence: 'high', dimension: 'density' },
      ));
    }

    if (trimmed.length > 300) {
      findings.push(makeFinding(
        'structure-long-line',
        'info',
        target.path,
        item.line,
        trimmed,
        '超长单行；考虑拆分。',
        { confidence: 'high', dimension: 'density' },
      ));
    }

    if (VAGUE_PATTERNS.some((re) => re.test(text)) && !/`|https?:\/\/|\d/.test(text)) {
      findings.push(makeFinding(
        'vague-rule',
        'low',
        target.path,
        item.line,
        trimmed,
        '含糊要求，缺少可观察触发条件/动作；考虑改成「当 X 时，做 Y，因为 Z」。',
        { confidence: 'medium', suggestion: '具体化触发条件 + 动作 + 理由', dimension: 'actionability' },
      ));
    }

    if (IDENTITY_PATTERNS.some((re) => re.test(text))) {
      findings.push(makeFinding(
        'identity-language',
        'low',
        target.path,
        item.line,
        trimmed,
        '人格/身份提示；模型通常不需要，考虑删除。',
        { confidence: 'medium', dimension: 'redundancy' },
      ));
    }

    if (KNOWN_HOSTS.includes(target.agent)) {
      for (const fact of HOST_FACTS) {
        if (fact.host === target.agent || !fact.re.test(text)) continue;
        findings.push(makeFinding(
          'host-specific-copy',
          'medium',
          target.path,
          item.line,
          trimmed,
          `非 ${fact.label} 文件里出现 ${fact.label} 专属事实；可能是复制到错误宿主，需确认或改写为本宿主事实。`,
          { confidence: 'medium', suggestion: '移回对应 Agent 文件，或改写为该宿主的实际工具/规则', dimension: 'agent-fit' },
        ));
        break;
      }
    }

    if (PLACEHOLDER_PATTERNS.some((re) => re.test(text))) {
      findings.push(makeFinding(
        'placeholder',
        'medium',
        target.path,
        item.line,
        trimmed,
        '未填占位符；会浪费上下文或误导 Agent。',
        { confidence: 'high', suggestion: '填写、删除或标为示例', dimension: 'quality' },
      ));
    }

    // 单条「必须」通常是正常规则；一行堆多个强指令才是「没人敢删的规则墙」。
    const directiveCount = (text.match(DIRECTIVE_COUNT_RE) ?? []).length;
    if (directiveCount >= 2 && !RATIONALE_RE.test(text) && rationaleCount < 8) {
      rationaleCount += 1;
      findings.push(makeFinding(
        'missing-rationale',
        'info',
        target.path,
        item.line,
        trimmed,
        '一行堆了多个强指令且没有说明理由；保留时考虑补充原因，便于后人判断是否可删。',
        { confidence: 'low', suggestion: '补充 because/否则/为了避免，或拆成具体触发条件', dimension: 'maintainability' },
      ));
    }

    if (GENERIC_PATTERNS.some((re) => re.test(text))) {
      findings.push(makeFinding(
        'generic-advice',
        'low',
        target.path,
        item.line,
        trimmed,
        '通用编程建议候选；模型通常已知，除非有具体触发条件否则考虑删除。',
        { confidence: 'medium', suggestion: '删除，或改写成具体触发条件/项目政策', dimension: 'redundancy' },
      ));
    }

    if (HARNESS_PATTERNS.some((re) => re.test(text))) {
      findings.push(makeFinding(
        'harness-duplication',
        'low',
        target.path,
        item.line,
        trimmed,
        '可能与 Agent 系统提示重复；需用该 Agent 的 /context 或官方文档确认，不能凭感觉删。',
        { confidence: 'low', suggestion: '用该 Agent 的 /context /memory 或官方文档确认；否则 ASK', dimension: 'redundancy' },
      ));
    }
  }

  for (const [heading, count] of headingTexts) {
    if (count > 1) {
      findings.push(makeFinding(
        'duplicate-heading',
        'low',
        target.path,
        1,
        heading,
        `标题重复 ${count} 次；可能有重复段落。`,
        { confidence: 'high', dimension: 'structure' },
      ));
    }
  }

  if (headings === 0 && nonEmptyNonHeading > 40) {
    findings.push(makeFinding(
      'structure-no-headings',
      'info',
      target.path,
      1,
      '',
      '超过 40 行但没有标题；考虑分组，便于维护。',
      { confidence: 'high', dimension: 'structure' },
    ));
  }

  if (nonEmptyNonHeading < 3) {
    findings.push(makeFinding(
      'empty-template',
      'medium',
      target.path,
      1,
      '',
      '文件几乎没有实际指令（可能是空模板）；不要当完整配置使用。',
      { confidence: 'high', suggestion: '标为模板或补全；不要据此合并到其他 Agent', dimension: 'quality' },
    ));
  }

  if (emphasisCount > 12 || boldCount > 20) {
    findings.push(makeFinding(
      'emphasis-density',
      'info',
      target.path,
      1,
      '',
      `强调词/加粗较多（强调词 ${emphasisCount}，加粗 ${boldCount}）；只保留最常被忽略的 1–2 条。`,
      { confidence: 'medium', dimension: 'density' },
    ));
  }

  if (longParagraphs > 3) {
    findings.push(makeFinding(
      'structure-too-many-long-paragraphs',
      'info',
      target.path,
      1,
      '',
      `${longParagraphs} 个超长段落；考虑一行一条或移到 skill/doc。`,
      { confidence: 'high', dimension: 'density' },
    ));
  }

  return findings;
}

function findLoadBudget(target, options) {
  const findings = [];
  if (options.warnLines > 0 && target.lines > options.warnLines) {
    findings.push(makeFinding(
      'line-budget',
      'info',
      target.path,
      1,
      '',
      `文件 ${target.lines} 行，超过提示阈值 ${options.warnLines}；预算只是启发式，不是删除依据。`,
      { confidence: 'high', dimension: 'density' },
    ));
  }
  const name = basename(target.path).toLowerCase();
  if ((name === 'claude.md' || name === 'claude.local.md') && target.bytes > 4 * 1024 * 1024) {
    findings.push(makeFinding(
      'load-budget',
      'medium',
      target.path,
      1,
      '',
      `CLAUDE.md 约 ${target.bytes} 字节，超过 Claude Code 4 MiB 的单文件上限，会被跳过。`,
      { confidence: 'high', dimension: 'loading' },
    ));
  }
  if (name === 'agents.md' && target.bytes > 32768) {
    findings.push(makeFinding(
      'load-budget',
      'medium',
      target.path,
      1,
      '',
      `AGENTS.md ${target.bytes} 字节，超过 Codex 默认约 32 KiB 的合并链预算，可能被截断。`,
      { confidence: 'medium', dimension: 'loading' },
    ));
  }
  if (name === 'memory.md' && (target.lines > 200 || target.bytes > 25600)) {
    findings.push(makeFinding(
      'load-budget',
      'medium',
      target.path,
      1,
      '',
      'MEMORY.md 超过约 200 行/25KB；超出部分可能不加载。',
      { confidence: 'medium', dimension: 'loading' },
    ));
  }
  return findings;
}

function findSilentConfig(target) {
  const findings = [];
  const dir = dirname(target.path);
  const name = basename(target.path).toLowerCase();

  if (name === 'agents.md' && existsSync(join(dir, 'CLAUDE.md'))) {
    findings.push(makeFinding(
      'silent-config',
      'medium',
      target.path,
      1,
      '',
      '同目录存在 CLAUDE.md；Claude Code 可能不读 AGENTS.md（或只读其一）。用 /context 验证，必要时用 @AGENTS.md 导入或去重。',
      { confidence: 'medium', dimension: 'loading' },
    ));
  }
  if (name === 'claude.md' && existsSync(join(dir, 'CLAUDE.local.md'))) {
    findings.push(makeFinding(
      'silent-config',
      'info',
      target.path,
      1,
      '',
      '同目录存在 CLAUDE.local.md；它也算 CLAUDE.md，可能切换 AGENTS.md 的加载。用 /context 验证。',
      { confidence: 'medium', dimension: 'loading' },
    ));
  }

  const claudeRules = join(dir, '.claude', 'rules');
  if (existsSync(claudeRules)) {
    try {
      for (const file of readdirSync(claudeRules)) {
        if (!file.endsWith('.md')) continue;
        const full = join(claudeRules, file);
        const text = readFileSync(full, 'utf8');
        const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (front && /\bglobs\s*:/.test(front[1]) && !/\bpaths\s*:/.test(front[1])) {
          findings.push(makeFinding(
            'silent-config',
            'medium',
            full,
            1,
            '',
            'Claude Code 的 .claude/rules 只认 paths:；这里的 globs: 会被忽略，规则可能全量加载。',
            { confidence: 'high', dimension: 'loading' },
          ));
        }
      }
    } catch {
      // 忽略不可读目录
    }
  }

  const cursorRules = join(dir, '.cursor', 'rules');
  if (existsSync(cursorRules)) {
    try {
      for (const file of readdirSync(cursorRules)) {
        if (file.endsWith('.md') && !file.endsWith('.mdc')) {
          findings.push(makeFinding(
            'silent-config',
            'low',
            join(cursorRules, file),
            1,
            '',
            'Cursor 可能忽略 .cursor/rules 下的普通 .md；用 .mdc。',
            { confidence: 'medium', dimension: 'loading' },
          ));
        }
      }
    } catch {
      // 忽略不可读目录
    }
  }

  const memory = join(dir, 'MEMORY.md');
  if (existsSync(memory)) {
    try {
      const text = readFileSync(memory, 'utf8');
      const lines = text.split(/\r\n|\n|\r/).length;
      if (lines > 200 || Buffer.byteLength(text, 'utf8') > 25600) {
        findings.push(makeFinding(
          'silent-config',
          'medium',
          memory,
          1,
          '',
          'MEMORY.md 超过约 200 行/25KB；超出部分可能不加载。',
          { confidence: 'medium', dimension: 'loading' },
        ));
      }
    } catch {
      // 忽略
    }
  }

  return findings;
}

function discoverUserFiles() {
  const home = homedir();
  const candidates = [
    join(home, '.claude', 'CLAUDE.md'),
    join(home, '.codex', 'AGENTS.md'),
    join(home, '.pi', 'agent', 'AGENTS.md'),
    join(home, '.qoder-cn', 'AGENTS.md'),
    join(home, '.qoderwork', 'awareness', 'main', 'AGENTS.md'),
    join(home, '.gemini', 'GEMINI.md'),
  ];
  return candidates.filter((file) => existsSync(file));
}

function discoverProjectFiles() {
  const cwd = process.cwd();
  const candidates = [
    join(cwd, 'AGENTS.md'),
    join(cwd, 'CLAUDE.md'),
    join(cwd, 'GEMINI.md'),
    join(cwd, '.github', 'copilot-instructions.md'),
  ];
  for (const dir of ['.claude/rules', '.cursor/rules']) {
    const full = join(cwd, dir);
    if (!existsSync(full)) continue;
    try {
      for (const file of readdirSync(full)) {
        if (file.endsWith('.md') || file.endsWith('.mdc')) candidates.push(join(full, file));
      }
    } catch {
      // 忽略
    }
  }
  return candidates.filter((file) => existsSync(file));
}

function auditFiles(paths, options) {
  const targets = [];
  for (const file of paths) targets.push(readTarget(file));
  if (targets.length === 0) throw new Error('没有找到可审计的指令文件；请传入路径或检查 Agent 默认路径。');

  const findings = [];
  findings.push(...findDuplicates(targets));
  findings.push(...findTopicConflicts(targets));
  for (const target of targets) {
    findings.push(...findSecrets(target));
    findings.push(...findPatternCandidates(target, options));
    findings.push(...findLoadBudget(target, options));
    findings.push(...findSilentConfig(target));
    findings.push(...findDeadReferences(target, options));
  }

  findings.forEach((finding, index) => {
    finding.id = `F${String(index + 1).padStart(3, '0')}`;
  });
  findings.sort((a, b) => (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    || a.file.localeCompare(b.file) || a.line - b.line);

  const bySeverity = { high: 0, medium: 0, low: 0, info: 0 };
  const byRule = {};
  for (const finding of findings) {
    bySeverity[finding.severity] += 1;
    byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: options.scope,
    options: {
      warnLines: options.warnLines,
      strict: options.strict,
      checkPaths: options.checkPaths,
    },
    targets: targets.map(({ text, ...rest }) => rest),
    summary: {
      targets: targets.length,
      findings: findings.length,
      bySeverity,
      byRule,
      approxTokens: targets.reduce((sum, target) => sum + target.approxTokens, 0),
    },
    findings,
  };
}

function colorize(text, color, enabled) {
  if (!enabled) return text;
  const code = { red: 31, yellow: 33, blue: 34, gray: 90, green: 32 }[color];
  return code ? `\u001b[${code}m${text}\u001b[0m` : text;
}

function severityLabel(severity, color) {
  const map = {
    high: colorize('HIGH', 'red', color),
    medium: colorize('MED', 'yellow', color),
    low: colorize('LOW', 'blue', color),
    info: colorize('INFO', 'gray', color),
  };
  return map[severity] ?? severity;
}

function formatHuman(result, color) {
  const out = [];
  out.push(colorize(`指令文件审计 v${VERSION}`, 'green', color));
  out.push('');
  out.push('目标：');
  for (const target of result.targets) {
    out.push(`  ${target.path}`);
    out.push(`    agent=${target.agent}  ${target.lines} 行 / ${target.chars} 字符 / ~${target.approxTokens} tokens  ${target.newline}${target.bom ? ' BOM' : ''}  ${target.encoding}`);
  }
  out.push('');
  out.push(`候选：${result.summary.findings} 条  ` + Object.entries(result.summary.bySeverity)
    .filter(([, count]) => count > 0)
    .map(([severity, count]) => `${severity}=${count}`)
    .join('  '));
  if (result.findings.length === 0) {
    out.push('未发现确定性候选。');
    return out.join('\n');
  }
  out.push('');
  for (const finding of result.findings) {
    out.push(`${severityLabel(finding.severity, color)} ${colorize(finding.rule, 'gray', color)} ${finding.file}:${finding.line} [${finding.id}]`);
    out.push(`  ${finding.message}`);
    if (finding.excerpt) out.push(`  > ${finding.excerpt.replace(/\s+/g, ' ').slice(0, 200)}`);
    if (finding.evidence.length > 0) {
      for (const evidence of finding.evidence.slice(0, 3)) {
        out.push(`  evidence: ${evidence.file}:${evidence.line}  ${String(evidence.excerpt).replace(/\s+/g, ' ').slice(0, 120)}`);
      }
    }
  }
  out.push('');
  out.push('提示：脚本只给候选/事实，不给 KEEP/DELETE；请按 SKILL.md 的五问和人工证据判断。');
  return out.join('\n');
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${HELP}`);
    return 1;
  }
  if (options.help) {
    process.stdout.write(HELP);
    return 0;
  }

  let paths = options.files;
  if (paths.length === 0) {
    if (options.scope === 'project') paths = discoverProjectFiles();
    else if (options.scope === 'user') paths = discoverUserFiles();
    else paths = discoverUserFiles().length > 0 ? discoverUserFiles() : discoverProjectFiles();
  }

  let result;
  try {
    result = auditFiles(paths, options);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const color = options.color && process.stdout.isTTY;
    process.stdout.write(`${formatHuman(result, color)}\n`);
  }

  if (options.strict && result.summary.bySeverity.high > 0) return 2;
  return 0;
}

const isDirectRun = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  process.exitCode = main();
}

export {
  auditFiles,
  approxTokens,
  bigrams,
  detectAgent,
  discoverProjectFiles,
  discoverUserFiles,
  findDeadReferences,
  findDuplicates,
  findLoadBudget,
  findPatternCandidates,
  findSecrets,
  findSilentConfig,
  findTopicConflicts,
  jaccard,
  normalizeLine,
  parseArgs,
  readTarget,
  splitLines,
};