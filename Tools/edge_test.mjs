#!/usr/bin/env node
/**
 * 边界/异常场景压测：验证所有错误路径优雅处理（无崩溃、有明确错误信息、App 存活）
 */
import { WebSocketServer } from 'ws';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
};

let ws = null, seq = 0;
const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const nextId = (kind) => `${runId}-${kind}-${++seq}`;
const pending = new Map();
const wss = new WebSocketServer({ port: 9800, path: '/ws' });

const sendWithId = (id, action, params = {}, timeoutSec = 12) => new Promise((resolve) => {
  if (!ws) { resolve({ ok: false, error: '未连接' }); return; }
  const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'timeout' }); }, timeoutSec * 1000);
  pending.set(id, (m) => { clearTimeout(timer); pending.delete(id); resolve(m); });
  ws.send(JSON.stringify({ id, action, params, timeout: timeoutSec }));
});
const send = (action, params = {}, timeoutSec = 12) => sendWithId(nextId('e'), action, params, timeoutSec);
const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

let flowStarted = false;
wss.on('connection', async (sock) => {
  // 每次连接：替换 ws + 绑定消息处理（App 重连/重启后流程可继续通信）；
  // 主动关闭旧连接，避免向死连接发送
  if (ws && ws !== sock) { try { ws.close(); } catch {} }
  ws = sock;
  clearTimeout(waitTimer);
  console.log('[edge_test] App 已连接' + (flowStarted ? '（重连，继续使用）' : '') + '\n');
  sock.on('message', (data) => {
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'result') { const e = pending.get(m.id); if (e) e(m); }
  });
  if (flowStarted) return;   // 主流程只执行一次，重连不重跑
  flowStarted = true;

  const alive = async (label) => {
    const r = await send('ping');
    check(`指令后 App 存活(${label})`, r.ok);
  };

  // ---- 1. DSL 解析边界 ----
  console.log('── DSL 解析边界 ──');
  const { parseScript } = await import('./iua_dsl.js');
  const parseCase = (name, text, expectError) => {
    try {
      parseScript(text);
      check(name, !expectError, expectError ? '应报错但没报' : '');
    } catch (e) {
      check(name, expectError, e.message.slice(0, 50));
    }
  };
  parseCase('空脚本', '', false);
  parseCase('纯注释', '# 只有注释', false);
  parseCase('未知命令报错', '飞起来 100', true);
  parseCase('点击缺参数报错', '点击', true);
  parseCase('点击只一个坐标报错', '点击 100', true);
  parseCase('输入缺文本报错', '输入 field.input', true);
  parseCase('断言缺参报错', '断言文本 label.counter', true);
  parseCase('负数坐标合法', '点击 -10 -20', false);
  parseCase('滑动带时长', '滑动 0 0 100 100 0.5', false);
  try {
    const steps = parseScript('点击 ' + '1'.repeat(4) + ' 2');
    check('超长数字不崩溃', true);
  } catch (e) { check('超长数字不崩溃', false, e.message.slice(0, 40)); }

  // ---- 2. App 指令边界 ----
  console.log('\n── App 指令边界 ──');
  let r;
  r = await send('dismiss_keyboard'); check('无键盘时 dismiss 优雅', r.ok, JSON.stringify(r.data));
  r = await send('connection_status');
  check('连接状态即时可查', r.ok && r.data.connected && r.data.state === 'connected' && r.data.url.includes(':9800/'), JSON.stringify(r.data));
  r = await send('capabilities');
  check('能力发现返回实际功能与限制', r.ok && r.data.frames.includes('binary') && r.data.strategies.includes('xpath') &&
    r.data.waitStates.includes('focused') && r.data.attributeOperators.includes('contains') &&
    r.data.limits.queueCapacity === 100 && r.data.limits.recordingStepLimit === 1000 &&
    r.data.limits.maxExpressionDepth === 64 && r.data.limits.maxComparePixels === 16777216 &&
    r.data.features.pickerSelection, JSON.stringify(r.data.limits));
  r = await send('accessibility_audit', { maxIssues: 1 });
  check('无障碍审计汇总与截断', r.ok && r.data.totalViews > 0 && r.data.maxIssues === 1 &&
    r.data.returnedCount <= 1 && r.data.issueCount >= r.data.returnedCount &&
    !!r.data.truncated === (r.data.issueCount > r.data.returnedCount), JSON.stringify(r.data).slice(0, 180));
  if (r.ok && r.data.issues.length > 0) {
    const issue = r.data.issues[0];
    check('无障碍问题包含定位与建议', !!issue.reason && !!issue.suggestion && !!issue.xpath && !!issue.rect);
  }
  r = await send('perf_start'); check('perf_start #1', r.ok);
  r = await send('perf_start'); check('perf_start 重复 → 明确报错', !r.ok && !r.data.sampling, r.error);
  r = await send('perf_mark', { label: '边界#1' });
  check('性能节点打标', r.ok && r.data.label === '边界#1' && r.data.elapsed >= 0 && r.data.metrics, r.error);
  r = await send('perf_mark', { label: '' }); check('空性能标记明确报错', !r.ok, r.error);
  r = await send('perf_stop');
  check('perf_stop 有数据且保留标记', r.ok && r.data.sampleCount >= 1 && r.data.markCount === 1 && r.data.marks?.[0]?.label === '边界#1' && !r.data.timeline, `${r.data?.sampleCount} 点`);
  r = await send('perf_stop'); check('perf_stop 未启动 → 明确报错', !r.ok, r.error);
  r = await send('perf_mark', { label: '未采样' }); check('未采样时打标明确报错', !r.ok, r.error);
  r = await send('perf_start', { interval: 0.01 });
  check('采样间隔下限在响应中一致', r.ok && r.data.interval === 0.1, JSON.stringify(r.data));
  r = await send('perf_stop'); check('打标测试后停止采样', r.ok);
  r = await send('tap', { x: -50, y: -50 }); check('负坐标 tap → 错误不崩溃', !r.ok, r.error?.slice(0, 40));
  r = await send('tap', { x: 99999, y: 99999 }); check('超界坐标 tap → 错误不崩溃', !r.ok, r.error?.slice(0, 40));
  r = await send('tap', { x: 'NaN', y: 10 }); check('NaN 坐标 → 拒绝而非转成 0', !r.ok, r.error?.slice(0, 40));
  r = await send('tap', { x: 'Infinity', y: 10 }); check('Infinity 坐标 → 拒绝', !r.ok, r.error?.slice(0, 40));
  r = await send('wait', { seconds: 'NaN' });
  check('NaN 等待时长 → 使用安全默认值', r.ok, r.error?.slice(0, 40));
  r = await send('orientation', { orientation: '斜屏' });
  check('非法屏幕方向明确报错', !r.ok && /PORTRAIT\/LANDSCAPE/.test(r.error || ''), r.error);
  r = await send('find_elements', { using: 'accessibility id', value: 'btn.counter', limit: 999999 });
  check('元素列表 limit 上限生效', r.ok && r.data.limit === 500 && r.data.count === 1, JSON.stringify(r.data.limit));
  r = await send('type_text', { text: '无目标输入' }); check('type_text 无焦点 → 明确报错', !r.ok, r.error?.slice(0, 40));
  await send('clear_text', { identifier: 'field.input' });
  r = await send('type_text', { identifier: 'field.input', text: '🎉emoji&<>"边界' });
  check('emoji/特殊字符输入', r.ok);
  r = await send('element_info', { identifier: 'field.input' });
  check('emoji 输入内容正确回读', r.ok && r.data.text === '🎉emoji&<>"边界', `"${r.data?.text}"`);
  r = await send('wait_for_attribute', { using: 'accessibility id', value: 'field.input', attribute: 'text', operator: 'equals', expected: '🎉emoji&<>"边界', timeout: 2 });
  check('等待文本等于特殊字符内容', r.ok && r.data.state === 'matched', r.error);
  r = await send('wait_for_attribute', { using: 'accessibility id', value: 'label.counter', attribute: 'text', operator: 'contains', expected: 'Count:', timeout: 2 });
  check('等待文本包含内容', r.ok, r.error);
  r = await send('wait_for_attribute', { using: 'accessibility id', value: 'btn.counter', attribute: 'enabled', operator: 'equals', expected: '1', timeout: 2 });
  check('等待任意属性相等', r.ok && r.data.actual === '1', r.error);
  r = await send('wait_for_attribute', { using: 'accessibility id', value: 'btn.counter', attribute: '不存在属性', operator: 'equals', expected: '1', timeout: 2 });
  check('未知等待属性立即报错', !r.ok && /unknown attribute/.test(r.error || ''), r.error);
  r = await send('wait_for_attribute', { using: 'accessibility id', value: 'btn.counter', attribute: 'text', operator: '乱写', expected: '1', timeout: 2 });
  check('非法属性等待运算符报错', !r.ok && /operator/.test(r.error || ''), r.error);
  r = await send('wait_for_attribute', { using: 'accessibility id', value: 'label.counter', attribute: 'text', operator: 'equals', expected: '永不匹配的文本', timeout: 0.5 });
  check('属性等待超时返回实际值', !r.ok && r.data?.actual?.includes('Count:') && r.data.expected === '永不匹配的文本', JSON.stringify(r.data));
  r = await send('wait_for_element', { using: 'accessibility id', value: 'field.input', state: 'focused', timeout: 2 });
  check('等待元素聚焦', r.ok && r.data.state === 'focused', r.error);
  r = await send('wait_for', { identifier: 'field.input', state: 'focused', timeout: 2 });
  check('裸 identifier 等待聚焦', r.ok, r.error);
  r = await send('wait_for_element', { using: 'accessibility id', value: 'btn.counter', state: 'visible', timeout: 2 });
  check('等待元素可见', r.ok, r.error);
  r = await send('wait_for_element', { using: 'accessibility id', value: 'btn.counter', state: 'enabled', timeout: 2 });
  check('等待元素可用', r.ok, r.error);
  r = await send('scroll_to', { identifier: 'label.counter' });
  check('滚动结果包含实际可见状态', r.ok && r.data.visible, JSON.stringify(r.data));
  r = await send('wait_for_element', { using: 'accessibility id', value: '不存在的元素xyz', state: 'hidden', timeout: 2 });
  check('元素移除满足等待隐藏', r.ok, r.error);
  r = await send('wait_for_element', { using: 'accessibility id', value: 'btn.counter', state: '乱写', timeout: 2 });
  check('非法等待状态 → 明确报错', !r.ok, r.error?.slice(0, 60));
  await send('dismiss_keyboard');
  r = await send('wait_for', { identifier: 'field.input', state: 'unfocused', timeout: 2 });
  check('等待元素失焦', r.ok, r.error);
  r = await send('view_tree', { maxDepth: -1 }); check('view_tree maxDepth=-1 不崩溃', r.ok);
  r = await send('screenshot', { quality: 99 }); check('screenshot 超范围 quality 不崩溃', r.ok);
  r = await send('element_info', { identifier: '不存在的元素xyz' }); check('element_info 不存在 → 错误', !r.ok, r.error?.slice(0, 40));
  const deepXPath = `//XCUIElementTypeButton[${'not('.repeat(70)}@name = "btn.counter"${')'.repeat(70)}]`;
  r = await send('find_element', { using: 'xpath', value: deepXPath });
  check('超深 XPath 嵌套被明确拒绝', !r.ok && /嵌套超过/.test(r.error || ''), r.error);
  r = await send('find_element', { using: '-ios predicate string', value: 'x'.repeat(17000) });
  check('超长 predicate 被拒绝且错误信息截断', !r.ok && /超过.*字符上限/.test(r.error || '') && r.error.length < 500, `${r.error?.length} 字符`);
  const tooManySteps = Array(130).fill('XCUIElementTypeOther').join('/');
  r = await send('find_element', { using: 'xpath', value: tooManySteps });
  check('XPath 路径步骤上限生效', !r.ok && /invalid xpath/.test(r.error || ''), r.error?.slice(0, 60));
  r = await send('find_element', { using: 'xpath', value: '//XCUIElementTypeButton[not(not(@name = "btn.counter"))]' });
  check('合理嵌套 XPath 仍可正常定位', r.ok && r.data.identifier === 'btn.counter', r.error);
  const visualBaseline = await send('screenshot', { quality: 2 });
  r = await send('screenshot_compare', { baseline: visualBaseline.data.image, thresholdPercent: -5, pixelTolerance: 300 });
  check('同屏视觉对比与参数钳制', r.ok && r.data.diffPixels === 0 && r.data.thresholdPercent === 0 && r.data.channelTolerance === 255 && r.data.diffRect === null, JSON.stringify(r.data));
  await send('tap_view', { identifier: 'btn.counter' });
  r = await send('screenshot_compare', { baseline: visualBaseline.data.image, thresholdPercent: 0 });
  check('视觉差异返回 diffRect', !r.ok && r.data.diffPixels > 0 && r.data.diffRect?.width > 0 && r.data.diffRect?.height > 0, JSON.stringify(r.data.diffRect));
  r = await send('screenshot_compare', { baseline: visualBaseline.data.image, thresholdPercent: 100 });
  check('视觉阈值 100 允许全部差异', r.ok && r.data.diffPixels > 0, r.error);
  r = await send('断言不存在 action 本身', { }); check('未知 action 清晰报错', !r.ok, r.error?.slice(0, 40));
  await alive('边界指令后');

  // ---- 3. 调度去重 / 状态 / 取消 / 队列上限 ----
  console.log('\n── 调度可靠性 ──');
  const readCounter = async () => {
    const info = await send('element_info', { identifier: 'label.counter' });
    return parseInt((info.data?.text || '').replace(/\D+/g, ''), 10) || 0;
  };
  const countBeforeDuplicate = await readCounter();
  const duplicateId = nextId('duplicate');
  const duplicatePromise = new Promise((resolve) => {
    const responses = [];
    const timer = setTimeout(() => { pending.delete(duplicateId); resolve(responses); }, 10000);
    pending.set(duplicateId, (m) => {
      responses.push(m);
      if (responses.length === 2) {
        clearTimeout(timer);
        pending.delete(duplicateId);
        resolve(responses);
      }
    });
    const payload = JSON.stringify({ id: duplicateId, action: 'tap_view', params: { identifier: 'btn.counter' }, timeout: 12 });
    ws.send(payload);
    ws.send(payload);
  });
  const duplicateResults = await duplicatePromise;
  check('执行中重复 ID 共享结果', duplicateResults.length === 2 && duplicateResults.every(r => r.ok), JSON.stringify(duplicateResults).slice(0, 100));
  const replayed = await sendWithId(duplicateId, 'tap_view', { identifier: 'btn.counter' });
  check('已完成指令从缓存重放', replayed.ok, replayed.error);
  check('重复点击与缓存重放只执行一次', await readCounter() === countBeforeDuplicate + 1, `${countBeforeDuplicate} → ${await readCounter()}`);

  const activeId = nextId('active');
  const queuedId = nextId('queued');
  const activeWait = sendWithId(activeId, 'wait', { seconds: 1.0 }, 5);
  const queuedWait = sendWithId(queuedId, 'wait', { seconds: 30 }, 35);
  await sleep(0.15);
  r = await send('dispatcher_status');
  check('长指令期间可即时查询队列', r.ok && r.data?.executingCommandId === activeId && r.data?.queuedCommandIds?.includes(queuedId), JSON.stringify(r.data));
  r = await send('cancel_command', { commandId: activeId });
  check('执行中指令拒绝破坏性取消', !r.ok && r.data?.status === 'executing', r.error);
  r = await send('cancel_command', { commandId: queuedId });
  check('待执行指令即时取消', r.ok && r.data?.status === 'cancelled', r.error);
  const queuedOutcome = await queuedWait;
  check('被取消指令收到明确结果', !queuedOutcome.ok && /cancelled/.test(queuedOutcome.error || ''), queuedOutcome.error);
  check('取消排队指令不影响当前指令', (await activeWait).ok);
  r = await send('cancel_command', { commandId: activeId });
  check('已完成指令取消返回 completed', !r.ok && r.data?.status === 'completed', r.error);

  const holdId = nextId('hold');
  const hold = sendWithId(holdId, 'wait', { seconds: 6 }, 10);
  await sleep(0.15);
  const flood = [];
  for (let i = 0; i < 100; i++) {
    const id = nextId('flood');
    flood.push(sendWithId(id, 'ping', {}, 12));
  }
  let saturated = false;
  for (let attempt = 0; attempt < 30 && !saturated; attempt++) {
    const status = await send('dispatcher_status');
    saturated = status.ok && status.data?.queuedCount === 100;
    if (!saturated) await sleep(0.1);
  }
  check('队列可压至 100 条容量', saturated);
  const overflow = await sendWithId(nextId('flood'), 'ping', {}, 12);
  const floodResults = await Promise.all(flood);
  await hold;
  check('队列容量内指令全部执行', floodResults.every(r => r.ok));
  check('第 101 条待执行指令被队列上限拒绝', !overflow.ok && /queue full/.test(overflow.error || ''), overflow.error);
  await alive('调度压测后');

  // ---- 4. 非法消息 ----
  console.log('\n── 非法消息 ──');
  const roundtrip = (label, raw) => new Promise((resolve) => {
    const id = nextId('raw');
    const timer = setTimeout(() => { pending.delete(id); resolve(null); }, 5000);
    pending.set(id, (m) => { clearTimeout(timer); pending.delete(id); resolve(m); });
    const payload = Buffer.isBuffer(raw) ? Buffer.from(raw.toString().replace('__ID__', id)) : raw.replace('__ID__', id);
    ws.send(payload);
  });
  let resp = await roundtrip('二进制JSON', Buffer.from('{"id":"__ID__","action":"ping","params":{}}'));
  check('二进制 JSON 帧正常执行', resp?.ok === true, resp?.error);
  resp = await roundtrip('非JSON', 'this is not json');
  check('非 JSON 文本被忽略(无响应)', resp === null);
  resp = await roundtrip('JSON数组', '["a","b"]');
  check('JSON 数组被忽略(无响应)', resp === null);
  resp = await roundtrip('缺action', '{"id":"__ID__"}');
  check('缺 action 立即返回格式错误', resp?.ok === false && resp?.data?.code === 'invalid_command', resp?.error);
  resp = await roundtrip('数字action', '{"id":"__ID__","action":123}');
  check('数字 action 立即返回格式错误', resp?.ok === false && resp?.data?.code === 'invalid_command', resp?.error);
  resp = await roundtrip('数组params', '{"id":"__ID__","action":"ping","params":[]}');
  check('非对象 params 立即返回格式错误', resp?.ok === false && resp?.data?.code === 'invalid_command', resp?.error);
  resp = await roundtrip('缺id', '{"action":"ping"}');
  check('缺 id 被忽略(无响应)', resp === null);
  await alive('非法消息后');

  // ---- 5. 状态一致性 ----
  console.log('\n── 状态一致性 ──');
  r = await send('clear_text', { identifier: 'field.input' });
  check('收尾清空输入', r.ok);
  r = await send('wait_for_attribute', { identifier: 'field.input', attribute: 'text', operator: 'equals', expected: '', timeout: 2 });
  check('等待空文本成功', r.ok && r.data.actual === '', r.error);
  r = await send('record_status');
  check('录制状态干净', r.ok && r.data.recording === false, JSON.stringify(r.data));

  // ---- 6. 条件块（真实 App）----
  console.log('\n── 条件块 ──');
  const { runSteps } = await import('./iua_runner.js');
  const ifOutcome = await runSteps(parseScript('如果 断言存在 btn.counter\n点击 btn.counter\n否则\n点击 btn.deleted\n结束如果'), send);
  check('条件块命中 如果 分支', ifOutcome.ok && /条件成立/.test(ifOutcome.results[0]?.detail ?? ''), ifOutcome.results[0]?.detail);
  const elseOutcome = await runSteps(parseScript('如果 断言存在 btn.deleted\n点击 btn.counter\n否则\n探活\n结束如果'), send);
  check('条件块命中 否则 分支', elseOutcome.ok && /条件不成立/.test(elseOutcome.results[0]?.detail ?? ''), elseOutcome.results[0]?.detail);
  const chainOutcome = await runSteps(parseScript('如果 断言存在 btn.deleted\n点击 btn.deleted\n否则如果 断言存在 btn.counter\n点击 btn.counter\n否则\n探活\n结束如果'), send);
  check('条件块命中 否则如果 分支', chainOutcome.ok && /第 2 个条件成立/.test(chainOutcome.results[0]?.detail ?? ''), chainOutcome.results[0]?.detail);
  const calcOutcome = await runSteps(parseScript('设置变量 n 2\n计算变量 m ${n} + 4'), send);
  check('计算变量在真机脚本中生效', calcOutcome.ok && calcOutcome.results[1]?.detail === 'm=6', calcOutcome.results[1]?.detail);
  const continueOutcome = await runSteps(parseScript('断言存在 missing.no.such.element\n探活'), send, undefined, { continueOnFailure: true });
  check('失败继续模式保留后续步骤', !continueOutcome.ok && continueOutcome.results.length === 2 && continueOutcome.results[1].pass,
    `results=${continueOutcome.results.length}`);
  await alive('条件块后');

  const passed = results.filter(Boolean).length;
  console.log(`\n========== 边界压测: ${passed}/${results.length} 通过 ==========`);
  process.exit(passed === results.length ? 0 : 1);
});

const waitTimer = setTimeout(() => { console.log('[edge_test] 超时未连上 App'); process.exit(1); }, 20000);
console.log('[edge_test] 监听 9800，等待 App…');
