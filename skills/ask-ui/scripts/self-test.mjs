#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  completeSession,
  createRound,
  loadSessionBundle,
  resumeRound,
  startHttpServer,
  stopServer,
} from './ask-ui.mjs';

const ASK_UI_SCRIPT = fileURLToPath(new URL('./ask-ui.mjs', import.meta.url));

async function runDirectAsk({ questionSet, answers, dataRoot, cwd, testDuplicate = false }) {
  const inputFile = path.join(cwd, `direct-${Date.now()}-${Math.random()}.json`);
  await fs.writeFile(inputFile, JSON.stringify(questionSet), 'utf8');
  const child = spawn(
    process.execPath,
    [ASK_UI_SCRIPT, 'ask', '--input', inputFile, '--data-dir', dataRoot, '--no-open'],
    { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const exitPromise = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });

  const readyUrl = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`ask readiness timeout: ${stderr}`)), 8000);
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      const match = stderr.match(/Ask UI ready at (http:\/\/127\.0\.0\.1:\d+\/\S+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`ask exited before readiness (${code}): ${stderr}`));
    });
  });

  const parsedUrl = new URL(readyUrl);
  const sessionId = decodeURIComponent(parsedUrl.pathname.split('/').at(-1));
  const token = parsedUrl.searchParams.get('token');
  const bundle = await (await fetch(
    `${parsedUrl.origin}/api/sessions/${encodeURIComponent(sessionId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  )).json();
  const roundNumber = bundle.session.currentRound;
  const endpoint = `${parsedUrl.origin}/api/sessions/${encodeURIComponent(sessionId)}/rounds/${roundNumber}/answers`;
  const request = {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ submissionId: `direct-${roundNumber}`, answers }),
  };
  const submitted = await fetch(endpoint, request);
  assert.equal(submitted.status, 200);
  assert.equal((await submitted.json()).duplicate, false);

  const answersPath = path.join(
    dataRoot,
    'sessions',
    sessionId,
    'rounds',
    String(roundNumber).padStart(3, '0'),
    'answers.json',
  );
  assert.ok(JSON.parse(await fs.readFile(answersPath, 'utf8')).submittedAt);

  if (testDuplicate) {
    const duplicate = await fetch(endpoint, request);
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).duplicate, true);
  }

  const exitCode = await exitPromise;
  assert.equal(exitCode, 0, stderr);
  return { ...JSON.parse(stdout), testReadyUrl: readyUrl };
}

async function stopDetachedServer(serverDataRoot) {
  if (!serverDataRoot) return;
  try {
    const info = JSON.parse(await fs.readFile(path.join(serverDataRoot, 'server.json'), 'utf8'));
    if (Number.isInteger(info.pid)) process.kill(info.pid, 'SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 200));
  } catch (error) {
    if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error;
  }
}

const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-ui-test-'));
const dataRoot = path.join(temporaryRoot, 'data');
let server;
let directDataRoot;

try {
  const first = await createRound({
    sessionTitle: '个人工作台需求确认收集',
    title: '第一轮：目标确认',
    questions: [
      {
        id: 'scope',
        type: 'single',
        title: '优先范围',
        options: [
          { id: 'personal', label: '个人工作台' },
          { id: 'team', label: '团队工作台' },
        ],
        recommendedOptionIds: ['personal'],
      },
      {
        id: 'modules',
        type: 'multiple',
        title: '首批模块',
        options: [
          { id: 'tasks', label: '任务' },
          { id: 'notes', label: '笔记' },
          { id: 'calendar', label: '日历' },
        ],
        recommendedOptionIds: ['tasks', 'notes'],
      },
      {
        id: 'context',
        type: 'text',
        title: '补充背景',
        required: false,
        recommendedDraft: '先做本地 Demo。',
      },
      {
        id: 'channel',
        type: 'single',
        title: '提醒渠道',
        allowOther: true,
        options: [
          { id: 'email', label: '邮件' },
          { id: 'chat', label: '即时消息' },
        ],
      },
    ],
  }, { dataDir: dataRoot, cwd: temporaryRoot });

  const invalidOther = await createRound({
    sessionTitle: '非法其他选项验证',
    title: '第一轮',
    questions: [
      {
        id: 'restricted',
        type: 'single',
        title: '固定选项',
        options: [
          { id: 'one', label: '选项一' },
          { id: 'two', label: '选项二' },
        ],
      },
    ],
  }, { dataDir: dataRoot, cwd: temporaryRoot });

  const started = await startHttpServer({
    dataRoot,
    token: 'self-test-token',
    persistServerInfo: false,
  });
  server = started.server;
  const base = `http://127.0.0.1:${started.info.port}`;
  const headers = {
    Authorization: 'Bearer self-test-token',
    'Content-Type': 'application/json',
  };

  const bundleResponse = await fetch(`${base}/api/sessions/${first.sessionId}`, { headers });
  assert.equal(bundleResponse.status, 200);
  const bundle = await bundleResponse.json();
  assert.equal(bundle.rounds.length, 1);
  assert.equal(bundle.rounds[0].questions.questions.length, 4);

  const rejectedOtherResponse = await fetch(
    `${base}/api/sessions/${invalidOther.sessionId}/rounds/1/answers`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        answers: [
          {
            questionId: 'restricted',
            selectedOptionIds: ['__other__'],
            text: '',
          },
        ],
      }),
    },
  );
  assert.equal(rejectedOtherResponse.status, 422);

  const rejectedSupplementResponse = await fetch(
    `${base}/api/sessions/${invalidOther.sessionId}/rounds/1/answers`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        answers: [
          {
            questionId: 'restricted',
            selectedOptionIds: ['one'],
            text: '',
            supplementaryText: 'x'.repeat(2001),
          },
        ],
      }),
    },
  );
  assert.equal(rejectedSupplementResponse.status, 422);

  const answers = [
    { questionId: 'scope', selectedOptionIds: ['personal'], text: '个人工作台优先，团队版后续迭代。', supplementaryText: '先覆盖个人高频场景。' },
    { questionId: 'modules', selectedOptionIds: ['tasks', 'notes'], text: '' },
    { questionId: 'context', selectedOptionIds: [], text: '先做本地 Demo。' },
    { questionId: 'channel', selectedOptionIds: ['__other__'], text: '桌面通知' },
  ];
  const draftResponse = await fetch(
    `${base}/api/sessions/${first.sessionId}/rounds/1/draft`,
    { method: 'POST', headers, body: JSON.stringify({ answers }) },
  );
  assert.equal(draftResponse.status, 200);

  const submitResponse = await fetch(
    `${base}/api/sessions/${first.sessionId}/rounds/1/answers`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ submissionId: 'self-test-submit', answers }),
    },
  );
  assert.equal(submitResponse.status, 200);
  assert.equal((await submitResponse.json()).duplicate, false);

  const resumed = await resumeRound(dataRoot, first.sessionId);
  assert.equal(resumed.status, 'submitted');
  assert.equal(resumed.roundNumber, 1);
  // 验证 text 字段持久化：补充说明、空文本、其他答案三种形态
  const scopeAnswer = resumed.answers.answers.find((a) => a.questionId === 'scope');
  assert.equal(scopeAnswer.text, '个人工作台优先，团队版后续迭代。');
  // 补充说明独立于 text 持久化
  assert.equal(scopeAnswer.supplementaryText, '先覆盖个人高频场景。');
  const modulesAnswer = resumed.answers.answers.find((a) => a.questionId === 'modules');
  assert.equal(modulesAnswer.text, '');
  const channelAnswer = resumed.answers.answers.find((a) => a.questionId === 'channel');
  assert.deepEqual(channelAnswer.selectedOptionIds, ['__other__']);
  assert.equal(channelAnswer.text, '桌面通知');

  await createRound({
    sessionId: first.sessionId,
    sessionTitle: '个人工作台需求确认收集',
    title: '第二轮：细节确认',
    basedOnRound: 1,
    questions: [
      {
        id: 'layout',
        type: 'single',
        title: '布局方式',
        options: [
          { id: 'tabs', label: 'Tab 切换' },
          { id: 'board', label: '看板' },
        ],
        recommendedOptionIds: ['tabs'],
      },
    ],
  }, { dataDir: dataRoot, cwd: temporaryRoot });

  const afterSecondRound = await loadSessionBundle(dataRoot, first.sessionId);
  assert.equal(afterSecondRound.rounds[0].status, 'processed');
  assert.equal(afterSecondRound.rounds[1].status, 'waiting_for_user');

  const completed = await completeSession(dataRoot, first.sessionId);
  assert.equal(completed.status, 'completed');

  directDataRoot = path.join(temporaryRoot, 'direct-data');
  const directFirst = await runDirectAsk({
    cwd: temporaryRoot,
    dataRoot: directDataRoot,
    testDuplicate: true,
    questionSet: {
      sessionTitle: '直接返回链路验证',
      title: '第一轮',
      wake: {
        mode: 'auto',
        provider: 'codex-app-server',
        sessionRef: 'must-not-be-called',
      },
      questions: [
        {
          id: 'scope',
          type: 'single',
          title: '范围',
          options: [{ id: 'opt-a', label: 'A' }, { id: 'opt-b', label: 'B' }],
          recommendedOptionIds: ['opt-a'],
        },
        {
          id: 'detail',
          type: 'text',
          title: '补充',
          required: false,
        },
      ],
    },
    answers: [
      { questionId: 'scope', selectedOptionIds: ['opt-a'], text: '' },
      { questionId: 'detail', selectedOptionIds: [], text: '第一轮完成' },
    ],
  });
  assert.equal(directFirst.status, 'submitted');
  assert.equal(directFirst.roundNumber, 1);

  const directSecond = await runDirectAsk({
    cwd: temporaryRoot,
    dataRoot: directDataRoot,
    questionSet: {
      sessionId: directFirst.sessionId,
      sessionTitle: '直接返回链路验证',
      title: '第二轮',
      basedOnRound: 1,
      questions: [
        {
          id: 'confirm',
          type: 'single',
          title: '确认结果',
          options: [{ id: 'yes', label: '确认' }, { id: 'adjust', label: '调整' }],
          recommendedOptionIds: ['yes'],
        },
        {
          id: 'note',
          type: 'text',
          title: '备注',
          required: false,
        },
      ],
    },
    answers: [
      { questionId: 'confirm', selectedOptionIds: ['yes'], text: '' },
      { questionId: 'note', selectedOptionIds: [], text: '第二轮完成' },
    ],
  });
  assert.equal(directSecond.roundNumber, 2);
  // 后续轮次复用同一持久服务器，URL 保持稳定
  assert.equal(directSecond.testReadyUrl, directFirst.testReadyUrl);
  const directBundle = await loadSessionBundle(directDataRoot, directFirst.sessionId);
  assert.equal(directBundle.rounds[0].status, 'processed');
  assert.equal(directBundle.rounds[0].deliveryMode, 'direct');
  assert.equal(directBundle.rounds[1].status, 'submitted');
  assert.equal(directBundle.session.wakeState, undefined);

  // 验证 stop 命令：终止分离 serve 进程并清理 server.json
  const stopDataRoot = path.join(temporaryRoot, 'stop-data');
  const serveChild = spawn(
    process.execPath,
    [ASK_UI_SCRIPT, 'serve', '--data-dir', stopDataRoot, '--port', '0'],
    { detached: true, stdio: 'ignore', windowsHide: true },
  );
  serveChild.unref();
  const stopServerFile = path.join(stopDataRoot, 'server.json');
  const serverFileExists = () => fs.access(stopServerFile).then(() => true, () => false);
  try {
    let serveInfo = null;
    const serveDeadline = Date.now() + 8000;
    while (Date.now() < serveDeadline) {
      serveInfo = JSON.parse(await fs.readFile(stopServerFile, 'utf8').catch(() => 'null'));
      if (serveInfo?.port && serveInfo?.token) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.ok(serveInfo?.port, 'detached serve did not write server.json in time');
    const healthUrl = `http://127.0.0.1:${serveInfo.port}/health?token=${encodeURIComponent(serveInfo.token)}`;
    assert.equal((await fetch(healthUrl)).status, 200);

    const stopResult = await stopServer(stopDataRoot);
    assert.equal(stopResult.stopped, true);
    assert.equal(stopResult.pid, serveInfo.pid);
    let aliveAfterStop = true;
    try {
      await fetch(healthUrl);
    } catch {
      aliveAfterStop = false;
    }
    assert.equal(aliveAfterStop, false, 'server still responds after stop');
    assert.equal(await serverFileExists(), false, 'server.json should be removed after stop');

    // 重复 stop：server.json 已被清理，应报告 no-server-info
    const repeatStop = await stopServer(stopDataRoot);
    assert.equal(repeatStop.stopped, false);
    assert.equal(repeatStop.reason, 'no-server-info');

    // stale server.json（端口已死）：不应触发终止动作，只清理描述文件
    await fs.writeFile(stopServerFile, JSON.stringify({
      pid: 2147483647,
      host: '127.0.0.1',
      port: 1,
      token: 'stale-token',
      dataRoot: stopDataRoot,
      startedAt: '2026-01-01T00:00:00.000Z',
    }), 'utf8');
    const staleStop = await stopServer(stopDataRoot);
    assert.equal(staleStop.stopped, false);
    assert.equal(staleStop.reason, 'not-running');
    assert.equal(await serverFileExists(), false, 'stale server.json should be removed');
  } finally {
    // 断言失败时兜底，避免分离测试进程泄漏
    try {
      process.kill(serveChild.pid);
    } catch {
      // 进程已被 stopServer 终止，忽略错误。
    }
  }
  process.stdout.write('ask-ui self-test passed\n');
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  // 直连 ask 复用持久服务器，测试结束需主动清理
  await stopDetachedServer(directDataRoot);
  await fs.rm(temporaryRoot, { recursive: true, force: true });
}
