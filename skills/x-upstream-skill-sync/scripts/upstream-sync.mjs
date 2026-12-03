#!/usr/bin/env node

/**
 * 上游技能同步辅助脚本（零依赖，Node ≥ 18，需要已登录的 gh）。
 *
 * 只负责「查、取、diff」；合并由 Agent 按 SKILL.md 的三方合并规则完成。
 *
 * 子命令：
 *   status  --repo <owner/repo> --path <技能路径> [--since <快照commit>] [--limit 100]
 *   fetch   --repo <owner/repo> --path <技能路径> --out <目录> [--ref <sha/分支>] [--clean]
 *   diff    --snapshot <目录> --upstream <目录> [--patch] [--exclude <子串>...]
 *   self-test
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const result = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith('--')) {
      result._.push(value);
      continue;
    }
    const key = value.slice(2);
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      result[key] = next;
      index += 1;
    } else {
      result[key] = true;
    }
  }
  return result;
}

function requireArg(args, name) {
  if (typeof args[name] !== 'string' || !args[name]) {
    throw new Error(`缺少参数 --${name}`);
  }
  return args[name];
}

function runGh(ghArgs) {
  const result = spawnSync('gh', ghArgs, {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(`无法执行 gh，请确认已安装并登录：${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`gh ${ghArgs[0]} 失败：${detail || `退出码 ${result.status}`}`);
  }
  return result.stdout;
}

function ghJson(ghArgs) {
  return JSON.parse(runGh(ghArgs));
}

function shortSha(sha) {
  return String(sha || '').slice(0, 7);
}

function firstLine(message) {
  return String(message || '').split('\n')[0].trim();
}

function commitDate(commit) {
  const value = commit?.commit?.committer?.date || commit?.commit?.author?.date;
  return value ? value.slice(0, 10) : 'unknown';
}

function skillPathQuery(skillPath) {
  return encodeURIComponent(skillPath.replace(/^\/+|\/+$/g, ''));
}

/**
 * 查询技能路径的最新提交；给出 --since 时用 compare 判断该路径自快照以来是否变化。
 *
 * 不能用「快照 commit 是否出现在路径提交列表」来判定：快照 commit 可能只改了仓库其他文件，
 * 本身并不在路径提交历史里。compare 按文件过滤才是准确判据。
 */
export async function status({ repo, skillPath, since, limit = '100' }) {
  const commits = ghJson([
    'api',
    `repos/${repo}/commits?path=${skillPathQuery(skillPath)}&per_page=${limit}`,
  ]);
  if (!Array.isArray(commits) || commits.length === 0) {
    throw new Error(`上游路径不存在或没有提交：${repo}/${skillPath}`);
  }
  const latest = commits[0];
  const lines = [
    `技能：${repo} → ${skillPath}`,
    `路径最新提交：${shortSha(latest.sha)} ${commitDate(latest)} ${firstLine(latest.commit.message)}`,
  ];

  if (!since) {
    lines.push(`（未提供 --since，仅显示最近 ${Math.min(10, commits.length)} 条路径提交）`);
    for (const commit of commits.slice(0, Math.min(10, commits.length))) {
      lines.push(`  ${shortSha(commit.sha)} ${commitDate(commit)} ${firstLine(commit.commit.message)}`);
    }
    return lines.join('\n');
  }

  if (latest.sha.startsWith(since) || since.startsWith(latest.sha)) {
    lines.push(`快照 ${shortSha(since)} 与该路径最新提交相同，无需同步。`);
    return lines.join('\n');
  }

  const branch = await defaultBranch(repo);
  const compare = ghJson([
    'api',
    `repos/${repo}/compare/${encodeURIComponent(since)}...${encodeURIComponent(branch)}`,
  ]);
  const prefix = `${skillPath.replace(/^\/+|\/+$/g, '')}/`;
  const files = (compare.files || []).filter(
    (file) => file.filename === skillPath || file.filename.startsWith(prefix),
  );

  if (files.length === 0) {
    lines.push(
      `快照 ${shortSha(since)} 之后该路径无变化`
      + `（仓库有新提交 ${compare.ahead_by ?? '?'} 个，但均未触及此路径）。`,
    );
    return lines.join('\n');
  }

  lines.push(
    `快照 ${shortSha(since)} 之后该路径有 ${files.length} 个文件变化`
    + `（仓库 ahead ${compare.ahead_by ?? '?'}）：`,
  );
  for (const file of files) {
    lines.push(
      `  ${file.status} ${file.filename} (+${file.additions ?? 0} -${file.deletions ?? 0})`,
    );
  }
  if (files.length === 300) {
    lines.push('  ⚠️ compare 的文件列表可能被截断（上限 300），请用 fetch + diff 复核。');
  }
  return lines.join('\n');
}

async function defaultBranch(repo) {
  return ghJson(['api', `repos/${repo}`]).default_branch;
}

/** 下载上游技能目录的全部文件到本地目录，保持相对路径。 */
export async function fetchSkill({ repo, skillPath, out, ref, clean = false }) {
  const resolvedOut = path.resolve(out);
  if (resolvedOut === path.resolve(process.cwd())) {
    throw new Error('--out 不能是当前目录，请指定专用输出目录');
  }
  const branch = ref || await defaultBranch(repo);
  const tree = ghJson(['api', `repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`]);
  if (tree.truncated) {
    process.stderr.write('警告：上游目录树被截断，可能漏掉文件。\n');
  }

  const prefix = `${skillPath.replace(/^\/+|\/+$/g, '')}/`;
  const entries = (tree.tree || []).filter(
    (entry) => entry.type === 'blob' && entry.path.startsWith(prefix),
  );
  if (entries.length === 0) {
    throw new Error(`上游路径下没有文件：${repo}/${skillPath}@${branch}`);
  }

  if (clean) await fsp.rm(resolvedOut, { recursive: true, force: true });
  await fsp.mkdir(resolvedOut, { recursive: true });

  const written = [];
  for (const entry of entries) {
    const blob = ghJson(['api', `repos/${repo}/git/blobs/${entry.sha}`]);
    const relative = entry.path.slice(prefix.length);
    const target = path.join(resolvedOut, relative);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    if (blob.encoding === 'base64') {
      await fsp.writeFile(target, Buffer.from(String(blob.content || '').replace(/\s/g, ''), 'base64'));
    } else {
      await fsp.writeFile(target, blob.content || '', 'utf8');
    }
    written.push(relative);
  }
  return { ref: branch, files: written, out: resolvedOut };
}

function relativeTo(base, fullPath) {
  return path.relative(base, fullPath).split(path.sep).join('/');
}

function toRelative(rawPath, snapshotDir, upstreamDir) {
  const normalized = path.normalize(rawPath);
  if (normalized.startsWith(upstreamDir)) return relativeTo(upstreamDir, normalized);
  if (normalized.startsWith(snapshotDir)) return relativeTo(snapshotDir, normalized);
  return rawPath;
}

/** 解析 `git diff -z --name-status`：status 与路径以 NUL 分隔，重命名占两个路径。 */
function parseNameStatusZ(output, snapshotDir, upstreamDir, excluded) {
  const groups = { A: [], D: [], M: [], R: [] };
  const tokens = output.split('\0');
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const code = token[0];
    if (!['A', 'D', 'M', 'R', 'C', 'T'].includes(code)) continue;
    if (code === 'R' || code === 'C') {
      const from = tokens[index + 1];
      const to = tokens[index + 2];
      index += 2;
      const relative = toRelative(to, snapshotDir, upstreamDir);
      if (!excluded(relative)) groups.R.push(relative);
    } else {
      const file = tokens[index + 1];
      index += 1;
      const relative = toRelative(file, snapshotDir, upstreamDir);
      if (!excluded(relative)) {
        groups[code === 'T' ? 'M' : code] ||= [];
        groups[code === 'T' ? 'M' : code].push(relative);
      }
    }
  }
  return groups;
}

/** 解析 `git diff -z --numstat`，返回相对上游目录的增删行数。 */
function parseNumstatZ(output, snapshotDir, upstreamDir) {
  const stats = new Map();
  const tokens = output.split('\0');
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const parts = token.split('\t');
    if (parts.length < 3) continue;
    const [added, deleted, file] = parts;
    if (!file) {
      // -z 模式下每条 numstat 记录都以空路径结尾，后跟旧路径与新路径两个 token；
      // 用上游侧（新路径）作为相对路径。
      const nextPath = tokens[index + 2] || tokens[index + 1];
      index += 2;
      if (nextPath) {
        stats.set(toRelative(nextPath, snapshotDir, upstreamDir), {
          added: Number(added) || 0,
          deleted: Number(deleted) || 0,
        });
      }
      continue;
    }
    stats.set(toRelative(file, snapshotDir, upstreamDir), {
      added: Number(added) || 0,
      deleted: Number(deleted) || 0,
    });
  }
  return stats;
}

function runGitDiff(gitArgs) {
  const result = spawnSync('git', gitArgs, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw new Error(`无法执行 git：${result.error.message}`);
  // git diff --no-index 有差异时退出码为 1，不是错误
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git diff 失败：${(result.stderr || '').trim()}`);
  }
  return result.stdout;
}

/**
 * 比较快照目录与上游目录，输出新增/删除/修改清单（可选附带完整 patch）。
 * exclude 为子串列表，命中相对路径的文件会被跳过。
 */
export function diffDirs({ snapshot, upstream, exclude = [], patch = false }) {
  const snapshotDir = path.resolve(snapshot);
  const upstreamDir = path.resolve(upstream);
  for (const dir of [snapshotDir, upstreamDir]) {
    if (!fs.existsSync(dir)) throw new Error(`目录不存在：${dir}`);
  }

  const excluded = (relative) => exclude.some((part) => relative.includes(part));
  const nameStatus = runGitDiff([
    '-c', 'core.quotepath=false',
    'diff', '--no-index', '-z', '--name-status', '--', snapshotDir, upstreamDir,
  ]);
  const numstat = runGitDiff([
    '-c', 'core.quotepath=false',
    'diff', '--no-index', '-z', '--numstat', '--', snapshotDir, upstreamDir,
  ]);
  const stats = parseNumstatZ(numstat, snapshotDir, upstreamDir);
  const groups = parseNameStatusZ(nameStatus, snapshotDir, upstreamDir, excluded);

  const labels = { A: '新增', D: '删除', M: '修改', R: '重命名' };
  const lines = [
    `快照：${snapshotDir}`,
    `上游：${upstreamDir}`,
    '',
  ];
  let total = 0;
  for (const code of ['A', 'D', 'M', 'R']) {
    const files = groups[code] || [];
    if (!files.length) continue;
    lines.push(`${labels[code]}（${files.length}）：`);
    for (const file of files) {
      const stat = stats.get(file);
      const suffix = stat ? `  +${stat.added} -${stat.deleted}` : '';
      lines.push(`  ${file}${suffix}`);
    }
    lines.push('');
    total += files.length;
  }
  if (total === 0) lines.push('没有差异（排除规则生效时也一样）。');
  if (exclude.length) lines.push(`排除规则：${exclude.join(', ')}`);

  if (patch) {
    lines.push('', '===== PATCH =====', runGitDiff([
      '-c', 'core.quotepath=false',
      'diff', '--no-index', '--', snapshotDir, upstreamDir,
    ]));
  }
  return lines.join('\n');
}

async function selfTest() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'upstream-sync-test-'));
  try {
    const snapshot = path.join(root, 'snapshot');
    const upstream = path.join(root, 'upstream');
    await fsp.mkdir(snapshot, { recursive: true });
    await fsp.mkdir(upstream, { recursive: true });
    await fsp.writeFile(path.join(snapshot, 'SKILL.md'), 'old\n', 'utf8');
    await fsp.writeFile(path.join(upstream, 'SKILL.md'), 'new\n', 'utf8');
    await fsp.writeFile(path.join(snapshot, 'gone.md'), 'gone\n', 'utf8');
    await fsp.writeFile(path.join(upstream, 'added.md'), 'added\n', 'utf8');
    await fsp.mkdir(path.join(snapshot, 'assets', 'qa'), { recursive: true });
    await fsp.mkdir(path.join(upstream, 'assets', 'qa'), { recursive: true });
    await fsp.writeFile(path.join(snapshot, 'assets', 'qa', 'shot.png'), 'a', 'utf8');
    await fsp.writeFile(path.join(upstream, 'assets', 'qa', 'shot.png'), 'b', 'utf8');

    const output = diffDirs({ snapshot, upstream, exclude: ['assets/qa'] });
    assertIncludes(output, '修改（1）');
    assertIncludes(output, 'SKILL.md');
    assertIncludes(output, '新增（1）');
    assertIncludes(output, 'added.md');
    assertIncludes(output, '删除（1）');
    assertIncludes(output, 'gone.md');
    assertNotIncludes(output, 'shot.png');

    const clean = diffDirs({ snapshot, upstream: snapshot });
    assertIncludes(clean, '没有差异');

    process.stdout.write('upstream-sync self-test passed\n');
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
}

function assertIncludes(haystack, needle) {
  if (!haystack.includes(needle)) {
    throw new Error(`自测失败：输出中缺少「${needle}」\n${haystack}`);
  }
}

function assertNotIncludes(haystack, needle) {
  if (haystack.includes(needle)) {
    throw new Error(`自测失败：输出中不应出现「${needle}」\n${haystack}`);
  }
}

function help() {
  return [
    'upstream-sync：上游技能同步辅助工具',
    '',
    '  status --repo <owner/repo> --path <技能路径> [--since <快照commit>] [--limit 100]',
    '  fetch  --repo <owner/repo> --path <技能路径> --out <目录> [--ref <sha/分支>] [--clean]',
    '  diff   --snapshot <目录> --upstream <目录> [--patch] [--exclude <子串>...]',
    '  self-test',
    '',
    '只负责查、取、diff；合并请按 SKILL.md 的三方合并规则手工完成。',
  ].join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const command = args._[0];
  if (!command || command === 'help' || args.help) {
    process.stdout.write(`${help()}\n`);
    return;
  }

  if (command === 'status') {
    process.stdout.write(`${await status({
      repo: requireArg(args, 'repo'),
      skillPath: requireArg(args, 'path'),
      since: typeof args.since === 'string' ? args.since : null,
      limit: typeString(args.limit, '100'),
    })}\n`);
    return;
  }

  if (command === 'fetch') {
    const result = await fetchSkill({
      repo: requireArg(args, 'repo'),
      skillPath: requireArg(args, 'path'),
      out: requireArg(args, 'out'),
      ref: typeof args.ref === 'string' ? args.ref : null,
      clean: Boolean(args.clean),
    });
    process.stdout.write(
      `已下载 ${result.files.length} 个文件到 ${result.out}（ref: ${result.ref}）\n`,
    );
    return;
  }

  if (command === 'diff') {
    process.stdout.write(`${diffDirs({
      snapshot: requireArg(args, 'snapshot'),
      upstream: requireArg(args, 'upstream'),
      exclude: excludeList(args.exclude),
      patch: Boolean(args.patch),
    })}\n`);
    return;
  }

  if (command === 'self-test') {
    await selfTest();
    return;
  }

  throw new Error(`未知子命令：${command}\n\n${help()}`);
}

function typeString(value, fallback) {
  return typeof value === 'string' && value ? value : fallback;
}

function excludeList(value) {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).filter(Boolean);
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
