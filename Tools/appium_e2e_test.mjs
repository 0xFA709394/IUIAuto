#!/usr/bin/env node
/**
 * Appium 桥 + 模拟器真机端到端验证
 *
 * 前置：已编译安装 IUIAutoExample，至少一台模拟器 booted。
 * 运行：node Tools/appium_e2e_test.mjs [--keep]
 *   --keep  测试结束后保留 bridge 进程（默认自动关闭）
 *
 * 自动完成：启动独立 appium_bridge（--takeover 接管 9800/4723）→ 拉起 App →
 * W3C session / 元素点击 / 输入 / 页面源码 / 截图 / W3C Actions / Appium 设备端点。
 */

import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const keep = process.argv.includes('--keep');
const BRIDGE_PORT = +(process.env.BRIDGE_PORT || 4724);
const APP_PORT = +(process.env.APP_PORT || 9800);
const BASE = `http://127.0.0.1:${BRIDGE_PORT}`;
const BUNDLE_ID = process.env.IUA_BUNDLE_ID || 'com.iuiauto.example';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function detectBootedSimulator() {
  const { stdout } = await execFileAsync('xcrun', ['simctl', 'list', 'devices', 'booted'], {
    env: { ...process.env, DEVELOPER_DIR: process.env.DEVELOPER_DIR || '/Applications/Xcode.app/Contents/Developer' },
  }).catch(() => ({ stdout: '' }));
  const iosLine = stdout.split('\n').find((line) => /iPhone|iPad/.test(line) && /\([0-9A-F-]{36}\)/.test(line));
  const match = iosLine ? iosLine.match(/\(([0-9A-F-]{36})\)/) : null;
  return match ? match[1] : null;
}

async function waitFor(label, fn, timeoutMs = 30000, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`${label} 超时${lastError ? `: ${lastError.message}` : ''}`);
}

async function request(method, path, body, timeoutMs = 30000) {
  const response = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: response.status, json };
}

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, pass: !!condition, detail });
  console.log(`${condition ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const udid = await detectBootedSimulator();
  if (!udid) throw new Error('未检测到已启动的模拟器：请先 ./build.sh 或 ./start.sh');
  console.log(`模拟器: ${udid}`);

  const child = spawn(process.execPath, [join(__dirname, 'appium_bridge.js'), '--takeover'], {
    cwd: __dirname,
    env: { ...process.env, BRIDGE_PORT: String(BRIDGE_PORT), APP_PORT: String(APP_PORT), IUA_UDID: udid },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let childLog = '';
  child.stdout.on('data', (data) => { childLog += data.toString(); });
  child.stderr.on('data', (data) => { childLog += data.toString(); });
  let aborted = false;

  try {
    await waitFor('WebDriver 桥启动', async () => {
      const r = await request('GET', '/status', undefined, 2000);
      return r.status === 200;
    }, 15000, 300);
    console.log(`桥已启动: ${BASE}`);

    await execFileAsync('xcrun', ['simctl', 'launch', udid, BUNDLE_ID]).catch(() => {});
    console.log('已请求拉起 App，等待连接…');

    const sessionResponse = await request('POST', '/session', {
      capabilities: {
        alwaysMatch: {
          platformName: 'iOS',
          'appium:automationName': 'IUIAuto',
          'appium:deviceName': 'iPhone Simulator',
        },
        firstMatch: [{}],
      },
    }, 40000);
    check('创建 W3C session', sessionResponse.status === 200 && !!sessionResponse.json?.value?.sessionId,
      JSON.stringify(sessionResponse.json?.value?.capabilities?.['appium:deviceName'] ?? sessionResponse.json));
    const sessionId = sessionResponse.json?.value?.sessionId;
    if (!sessionId) throw new Error('session 创建失败: ' + JSON.stringify(sessionResponse.json));

    const find = async (using, value) => {
      const r = await request('POST', `/session/${sessionId}/element`, { using, value });
      return r.status === 200 ? r.json.value['element-6066-11e4-a52e-4f735466cecf'] : null;
    };

    // 复位界面（残留弹窗/键盘/滚动位置），保证脚本从任意历史状态都可重复运行。
    // 显式指定 scroll.demo，避免误用键盘等系统 UIScrollView。
    await request('POST', `/session/${sessionId}/alert/dismiss`).catch(() => {});
    await sleep(250);
    await request('POST', `/session/${sessionId}/appium/device/hide_keyboard`);
    await sleep(600);
    const demoScroll = await find('accessibility id', 'scroll.demo');
    if (demoScroll) {
      await request('POST', `/session/${sessionId}/execute/sync`, {
        script: 'mobile: scrollToTop',
        args: [{ element: { ELEMENT: demoScroll } }],
      });
    }
    await sleep(800);

    const source = await request('GET', `/session/${sessionId}/source`);
    check('页面源码 XML', source.status === 200 && source.json.value.includes('AppiumAUT') &&
      source.json.value.includes('XCUIElementTypeButton'), `${source.json.value?.length ?? 0} 字节`);

    const button = await find('accessibility id', 'btn.counter');
    const label = await find('accessibility id', 'label.counter');
    check('按 accessibility id 查找元素', !!button && !!label);

    const appState = await request('POST', `/session/${sessionId}/appium/device/app_state`, { bundleId: BUNDLE_ID });
    check('Appium app_state 端点', appState.status === 200 && appState.json.value === 4,
      JSON.stringify(appState.json.value));
    const appInstalled = await request('POST', `/session/${sessionId}/appium/device/app_installed`, { bundleId: BUNDLE_ID });
    check('Appium app_installed 端点', appInstalled.status === 200 && appInstalled.json.value === true);

    const scrollParent = await find('accessibility id', 'scroll.demo');
    if (scrollParent) {
      const childResponse = await request('POST', `/session/${sessionId}/element/${scrollParent}/element`,
        { using: 'accessibility id', value: 'btn.counter' });
      const childId = childResponse.json?.value?.['element-6066-11e4-a52e-4f735466cecf'];
      check('链式父元素查找子元素', childResponse.status === 200 && !!childId,
        JSON.stringify(childResponse.json?.value?.error ?? ''));
    } else {
      check('链式父元素查找子元素', false, 'scroll.demo 不存在');
    }

    const beforeText = await request('GET', `/session/${sessionId}/element/${label}/text`);
    const beforeCount = parseInt(String(beforeText.json.value).replace(/\D+/g, ''), 10) || 0;
    check('读取元素文本', beforeText.status === 200, `"${beforeText.json.value}"`);

    const buttonRect = await request('GET', `/session/${sessionId}/element/${button}/rect`);
    const click = await request('POST', `/session/${sessionId}/element/${button}/click`);
    check('元素点击', click.status === 200,
      `rect=${JSON.stringify(buttonRect.json?.value ?? {})} ${click.status === 200 ? '' : JSON.stringify(click.json?.value ?? click.json).slice(0, 260)}`);
    const afterText = await request('GET', `/session/${sessionId}/element/${label}/text`);
    const afterCount = parseInt(String(afterText.json.value).replace(/\D+/g, ''), 10) || 0;
    check('点击真实生效（计数 +1）', afterCount === beforeCount + 1, `${beforeText.json.value} → ${afterText.json.value}`);

    const invalidLocator = await request('POST', `/session/${sessionId}/element`, { using: 'xpath', value: '//[' });
    check('无效 XPath 返回 invalid selector', invalidLocator.status === 400 &&
      invalidLocator.json?.value?.error === 'invalid selector', JSON.stringify(invalidLocator.json?.value));
    const unknownAttribute = await request('GET', `/session/${sessionId}/element/${button}/attribute/not-an-attribute`);
    check('未知属性返回 null', unknownAttribute.status === 200 && unknownAttribute.json.value === null);

    const decimalXPath = await request('POST', `/session/${sessionId}/element`,
      { using: 'xpath', value: '//XCUIElementTypeSlider[@value=50.0]' });
    check('XPath 小数数值比较', decimalXPath.status === 200, JSON.stringify(decimalXPath.json?.value?.error ?? ''));
    const appChain = await request('POST', `/session/${sessionId}/elements`,
      { using: '-ios class chain', value: '**/XCUIElementTypeApplication/XCUIElementTypeWindow' });
    const appChainCount = Array.isArray(appChain.json?.value) ? appChain.json.value.length : 0;
    check('Class Chain Application 根节点', appChain.status === 200 && appChainCount > 0, `${appChainCount} 个`);

    const field = await find('xpath', '//XCUIElementTypeTextField[@name="field.input"]');
    check('XPath 定位输入框', !!field);
    await request('POST', `/session/${sessionId}/element/${field}/clear`);
    await request('POST', `/session/${sessionId}/element/${field}/value`, { text: 'Appium E2E 你好' });
    const fieldText = await request('GET', `/session/${sessionId}/element/${field}/text`);
    check('sendKeys / clear', fieldText.json.value === 'Appium E2E 你好', `"${fieldText.json.value}"`);

    const active = await request('GET', `/session/${sessionId}/element/active`);
    check('W3C active element 端点', active.status === 200 &&
      !!active.json?.value?.['element-6066-11e4-a52e-4f735466cecf']);

    // 输入后键盘可能遮挡提交按钮，先收起
    await request('POST', `/session/${sessionId}/appium/device/hide_keyboard`);
    await sleep(600);

    const submit = await find('label', '提交');
    check('label 定位按钮', !!submit);
    await request('POST', `/session/${sessionId}/element/${submit}/click`);
    const output = await find('accessibility id', 'label.output');
    const outputText = output ? await request('GET', `/session/${sessionId}/element/${output}/text`) : null;
    check('提交联动生效', !!outputText && String(outputText.json.value).includes('Appium E2E 你好'),
      outputText?.json?.value ?? '');

    // ---- Appium alert：真实 UIAlertController（Demo 的「弹窗测试」按钮）----
    const alertButton = await find('accessibility id', 'btn.alert');
    check('弹窗触发按钮存在', !!alertButton);
    if (alertButton) {
      await request('POST', `/session/${sessionId}/element/${alertButton}/click`);
      await sleep(400);
      const alertText = await request('GET', `/session/${sessionId}/appium/alert/text`);
      check('读取弹窗文本', alertText.status === 200 && String(alertText.json.value).includes('请输入内容'),
        `"${alertText.json.value}"`);
      const setAlertText = await request('POST', `/session/${sessionId}/appium/alert/text`, { text: 'E2E 弹窗输入' });
      check('设置弹窗文本', setAlertText.status === 200);
      const acceptAlert = await request('POST', `/session/${sessionId}/appium/alert/accept`);
      check('接受弹窗', acceptAlert.status === 200);
      await sleep(350);
      const outputAfterAlert = output ? await request('GET', `/session/${sessionId}/element/${output}/text`) : null;
      check('弹窗按钮回调生效', !!outputAfterAlert && String(outputAfterAlert.json.value).includes('弹窗确认: E2E 弹窗输入'),
        outputAfterAlert?.json?.value ?? '');
      const noAlert = await request('GET', `/session/${sessionId}/appium/alert/text`);
      check('弹窗关闭后返回 no such alert', noAlert.status === 404);

      // ---- mobile: getAlertButtons / selectAlertButton（再弹一次选「取消」）----
      const reAlert = await request('POST', `/session/${sessionId}/element/${alertButton}/click`);
      if (reAlert.status === 200) {
        await sleep(400);
        const buttons = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: getAlertButtons', args: [] });
        check('mobile: getAlertButtons', buttons.status === 200 &&
          Array.isArray(buttons.json.value) && buttons.json.value.includes('取消') &&
          buttons.json.value.includes('确定'), JSON.stringify(buttons.json.value));
        const select = await request('POST', `/session/${sessionId}/execute/sync`, {
          script: 'mobile: selectAlertButton', args: [{ buttonLabel: '取消' }],
        });
        check('mobile: selectAlertButton(取消)', select.status === 200 &&
          select.json.value?.clicked === '取消', JSON.stringify(select.json?.value));
        await sleep(500);
        const closedCheck = await request('GET', `/session/${sessionId}/appium/alert/text`);
        check('取消后弹窗关闭', closedCheck.status === 404);
      } else {
        check('mobile: getAlertButtons', false, '弹窗按钮不可用');
      }
    }

    const screenshot = await request('GET', `/session/${sessionId}/screenshot`);
    check('窗口截图', screenshot.status === 200 && screenshot.json.value.length > 1000,
      `${screenshot.json.value?.length ?? 0} base64 字符`);
    const elementScreenshot = await request('GET', `/session/${sessionId}/element/${button}/screenshot`);
    check('元素截图', elementScreenshot.status === 200 && elementScreenshot.json.value.length > 500,
      `${elementScreenshot.json.value?.length ?? 0} base64 字符`);

    const beforeActionCount = afterCount;
    const actions = await request('POST', `/session/${sessionId}/actions`, {
      actions: [{
        type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' },
        actions: [
          { type: 'pointerMove', duration: 0, x: 200, y: 320, origin: 'viewport' },
          { type: 'pointerDown', button: 0 },
          { type: 'pause', duration: 80 },
          { type: 'pointerUp', button: 0 },
        ],
      }],
    });
    check('W3C Actions tap', actions.status === 200);
    await sleep(250);
    const afterActionText = await request('GET', `/session/${sessionId}/element/${label}/text`);
    const afterActionCount = parseInt(String(afterActionText.json.value).replace(/\D+/g, ''), 10) || 0;
    check('W3C Actions 真实生效（计数 +1）', afterActionCount === beforeActionCount + 1,
      `${beforeActionCount} → ${afterActionCount}`);

    const orientation = await request('GET', `/session/${sessionId}/orientation`);
    check('方向读取', orientation.status === 200, orientation.json.value);
    const keyboard = await request('GET', `/session/${sessionId}/appium/device/is_keyboard_shown`);
    check('键盘状态', keyboard.status === 200 && typeof keyboard.json.value === 'boolean', String(keyboard.json.value));
    const clipboardSet = await request('POST', `/session/${sessionId}/appium/device/set_clipboard`, { content: 'iuiauto e2e' });
    const clipboardGet = await request('GET', `/session/${sessionId}/appium/device/get_clipboard`);
    check('剪贴板 set/get', clipboardSet.status === 200 && clipboardGet.json.value === 'iuiauto e2e');
    const deviceInfo = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: deviceInfo', args: [] });
    check('mobile: deviceInfo', deviceInfo.status === 200 && deviceInfo.json.value.bundleId === BUNDLE_ID,
      deviceInfo.json.value?.bundleId ?? '');
    const agentCaps = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: getAgentCapabilities', args: [] });
    check('mobile: getAgentCapabilities', agentCaps.status === 200 &&
      agentCaps.json.value?.limits?.queueCapacity === 100 && !!agentCaps.json.value?.features?.pickerSelection);
    const audit = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: accessibilityAudit', args: [{ maxIssues: 1 }],
    });
    check('mobile: accessibilityAudit', audit.status === 200 && audit.json.value.totalViews > 0 &&
      audit.json.value.returnedCount <= 1 && audit.json.value.issueCount >= audit.json.value.returnedCount);
    const waitVisible = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: waitForElement', args: [{ element: { ELEMENT: button }, state: 'visible', timeout: 2 }],
    });
    check('mobile: waitForElement 可见', waitVisible.status === 200 && waitVisible.json.value.state === 'visible');
    const waitText = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: waitForAttribute', args: [{ using: 'accessibility id', value: 'label.counter', attribute: 'text', operator: 'contains', expected: 'Count:', timeout: 2 }],
    });
    check('mobile: waitForAttribute 文本包含', waitText.status === 200 && waitText.json.value.state === 'matched');

    // ---- JSON Wire 兼容 / 外观 / settings ----
    let mgmt = await request('GET', `/session/${sessionId}/element/${button}/location`);
    check('JSON Wire element location', mgmt.status === 200 && mgmt.json.value.x >= 0,
      JSON.stringify(mgmt.json.value));
    const elemSize = await request('GET', `/session/${sessionId}/element/${button}/size`);
    check('JSON Wire element size', elemSize.status === 200 && elemSize.json.value.width > 0,
      JSON.stringify(elemSize.json.value));
    const liveRect = (await request('GET', `/session/${sessionId}/element/${button}/rect`)).json.value;
    const beforeTouch = parseInt(String((await request('GET', `/session/${sessionId}/element/${label}/text`)).json.value).replace(/\D+/g, ''), 10) || 0;
    mgmt = await request('POST', `/session/${sessionId}/touch/perform`, {
      actions: [{
        action: 'tap',
        options: { x: liveRect.x + liveRect.width / 2, y: liveRect.y + liveRect.height / 2 },
      }],
    });
    await sleep(250);
    const afterTouch = parseInt(String((await request('GET', `/session/${sessionId}/element/${label}/text`)).json.value).replace(/\D+/g, ''), 10) || 0;
    check('JSON Wire touch/perform tap 生效', mgmt.status === 200 && afterTouch === beforeTouch + 1,
      `${beforeTouch} → ${afterTouch}`);

    mgmt = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: setAppearance', args: [{ style: 'dark' }] });
    check('mobile: setAppearance', mgmt.status === 200 && mgmt.json.value.style === 'dark',
      JSON.stringify(mgmt.json.value));
    mgmt = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: getAppearance', args: [] });
    check('mobile: getAppearance', mgmt.status === 200 && mgmt.json.value.style === 'dark',
      JSON.stringify(mgmt.json.value));
    await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: setAppearance', args: [{ style: 'light' }] });

    const settingsSet = await request('POST', `/session/${sessionId}/appium/settings`, { settings: { screenshotQuality: 1 } });
    const settingsGet = await request('GET', `/session/${sessionId}/appium/settings`);
    check('appium settings screenshotQuality', settingsSet.status === 200 &&
      settingsGet.json.value.screenshotQuality === 1);
    const settingsShot = await request('GET', `/session/${sessionId}/screenshot`);
    check('screenshotQuality=1 截图仍可用', settingsShot.status === 200 && settingsShot.json.value.length > 1000);
    // 恢复默认，避免后续 compareImages 基线与 App 内截图尺寸不一致
    await request('POST', `/session/${sessionId}/appium/settings`, { settings: { screenshotQuality: 2 } });

    // ---- source JSON / getStatusBars / compare_images 端点 / geo 别名 / picker ----
    const sourceJson = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: source', args: [{ format: 'json' }],
    });
    const jsonTree = (() => { try { return JSON.parse(sourceJson.json.value); } catch { return null; } })();
    check('mobile: source format=json', sourceJson.status === 200 && !!jsonTree?.windows,
      `${sourceJson.json.value?.length ?? 0} 字节`);

    const barsSet = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: setStatusBars', args: [{ time: '9:41', batteryLevel: 90 }],
    });
    const barsGet = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: getStatusBars', args: [] });
    check('mobile: getStatusBars', barsSet.status === 200 && barsGet.status === 200 &&
      barsGet.json.value?.overrides?.time === '09:41', JSON.stringify(barsGet.json.value));
    await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: resetStatusBar', args: [] });

    const cmpEndpoint = await request('POST', `/session/${sessionId}/appium/compare_images`, {
      firstImage: (await request('GET', `/session/${sessionId}/screenshot`)).json.value,
    });
    check('POST /appium/compare_images 端点', cmpEndpoint.status === 200 && cmpEndpoint.json.value.pass === true);

    const geoAliasSet = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: setGeoLocation', args: [{ latitude: 31.2304, longitude: 121.4737 }],
    });
    const geoAliasGet = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: getGeoLocation', args: [] });
    check('mobile: set/getGeoLocation 别名', geoAliasSet.status === 200 && geoAliasGet.json.value?.latitude === 31.2304,
      JSON.stringify(geoAliasGet.json.value));

    const picker = await find('accessibility id', 'picker.wheel');
    if (picker) {
      const first = await request('POST', `/session/${sessionId}/execute/sync`, {
        script: 'mobile: selectPickerWheelValue', args: [{ element: { ELEMENT: picker }, order: 'first' }],
      });
      await sleep(400);
      const readPickedText = async () => {
        const label = await find('accessibility id', 'label.pickerValue');
        return label ? String((await request('GET', `/session/${sessionId}/element/${label}/text`)).json.value) : '';
      };
      const firstText = await readPickedText();
      const fruits = ['Apple', 'Banana', 'Cherry', 'Grape', 'Lemon', 'Mango', 'Peach'];
      let next = null;
      let pickedText = '';
      let expected = null;
      let matched = false;
      for (let attempt = 0; attempt < 3 && !matched; attempt++) {
        const currentText = await readPickedText();
        const current = fruits.findIndex((fruit) => currentText.includes(fruit));
        expected = current >= 0 ? fruits[Math.min(current + 1, fruits.length - 1)] : null;
        next = await request('POST', `/session/${sessionId}/execute/sync`, {
          script: 'mobile: selectPickerWheelValue', args: [{ element: { ELEMENT: picker }, order: 'next' }],
        });
        await sleep(300);
        pickedText = await readPickedText();
        matched = !!expected && pickedText.includes(expected);
      }
      check('mobile: selectPickerWheelValue 联动', first.status === 200 && next.status === 200 && matched,
        `${firstText} → ${pickedText}（预期 ${expected}）`);
    } else {
      check('mobile: selectPickerWheelValue 联动', false, 'picker.wheel 不存在');
    }

    // ---- mobile: scroll XCUITest 语义 / compareImages / events ----
    if (demoScroll) {
      const toBottom = await request('POST', `/session/${sessionId}/execute/sync`, {
        script: 'mobile: scrollToBottom', args: [{ element: { ELEMENT: demoScroll } }],
      });
      check('预置：滚动到底部', toBottom.status === 200);
      await sleep(400);
      const scrollBack = await request('POST', `/session/${sessionId}/execute/sync`, {
        script: 'mobile: scroll',
        args: [{ name: 'field.input', direction: 'up' }],
      });
      check('mobile: scroll(name) 滚回目标并返回句柄', scrollBack.status === 200 &&
        !!scrollBack.json.value?.['element-6066-11e4-a52e-4f735466cecf'],
        JSON.stringify(scrollBack.json?.value?.error ?? ''));
    } else {
      check('mobile: scroll(name) 滚回目标并返回句柄', false, 'scroll.demo 不存在');
    }

    const shotBase = (await request('GET', `/session/${sessionId}/screenshot`)).json.value;
    const compare = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: compareImages', args: [{ firstImage: shotBase }],
    });
    check('mobile: compareImages 同屏对比', compare.status === 200 && compare.json.value.pass === true,
      `diff=${compare.json.value?.diffPercent}%`);

    const events = await request('GET', `/session/${sessionId}/appium/events`);
    check('Appium events API', events.status === 200 &&
      (events.json.value?.events?.sessionStarted?.length ?? 0) >= 1);

    // ---- 日志 / 位置 / 状态栏 ----
    const logTypes = await request('GET', `/session/${sessionId}/log/types`);
    check('getLogs log/types', logTypes.status === 200 && logTypes.json.value.includes('syslog'));
    const logs = await request('POST', `/session/${sessionId}/log`, { type: 'syslog' });
    check('getLogs syslog 非空（App 流式日志）', logs.status === 200 && logs.json.value.length > 0,
      `${logs.json.value?.length ?? 0} 条`);
    const sysBars = await request('GET', `/session/${sessionId}/appium/device/system_bars`);
    check('system_bars', sysBars.status === 200 && sysBars.json.value.statusBar.height > 0,
      JSON.stringify(sysBars.json.value));
    const viewport = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: viewportRect', args: [] });
    check('mobile: viewportRect', viewport.status === 200 && viewport.json.value.height > 0,
      JSON.stringify(viewport.json.value));
    const geoSet = await request('POST', `/session/${sessionId}/location`, { latitude: 31.2304, longitude: 121.4737 });
    const geoGet = await request('GET', `/session/${sessionId}/location`);
    check('地理位置 set/get', geoSet.status === 200 && geoGet.json.value.latitude === 31.2304,
      JSON.stringify(geoGet.json.value));
    const geoClear = await request('DELETE', `/session/${sessionId}/location`);
    check('地理位置 clear', geoClear.status === 200);

    // ---- 权限 / App 字符串 / 剪贴板 ----
    // 权限变更可能杀掉运行中的 App：显式带 bundleId，桥会自动等重连
    mgmt = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: setPermission', args: [{ service: 'photos', state: 'granted', bundleId: BUNDLE_ID }],
    });
    check('mobile: setPermission grant', mgmt.status === 200, JSON.stringify(mgmt.json?.value?.error ?? ''));
    await sleep(500);
    mgmt = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: resetPermission', args: [{ service: 'photos', bundleId: BUNDLE_ID }],
    });
    check('mobile: resetPermission', mgmt.status === 200, JSON.stringify(mgmt.json?.value?.error ?? ''));
    await sleep(500);

    const strings = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: getAppStrings', args: [{ language: 'zh-Hans' }],
    });
    check('mobile: getAppStrings', strings.status === 200 &&
      strings.json.value?.strings?.['demo.greeting'] === '你好，IUIAuto',
      strings.json.value?.language ?? JSON.stringify(strings.json?.value?.error ?? ''));

    const clipSet = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: setClipboard', args: [{ content: 'appium clipboard' }],
    });
    const clipGet = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: getClipboard', args: [] });
    check('mobile: setClipboard/getClipboard', clipSet.status === 200 &&
      clipGet.json.value === 'appium clipboard', `${clipGet.json.value}`);

    // ---- 状态栏伪造 / 媒体注入 / launchApp（第七轮）----
    const barSet = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: setStatusBars', args: [{ time: '9:41', batteryLevel: 80, batteryState: 'charging' }],
    });
    check('mobile: setStatusBars', barSet.status === 200, JSON.stringify(barSet.json?.value?.error ?? ''));
    const barReset = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: resetStatusBar', args: [] });
    check('mobile: resetStatusBar', barReset.status === 200);
    const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const media = await request('POST', `/session/${sessionId}/execute/sync`, {
      script: 'mobile: addMedia', args: [{ files: [{ payload: tinyPng, ext: 'png' }] }],
    });
    check('mobile: addMedia', media.status === 200 && media.json.value?.added === 1,
      JSON.stringify(media.json?.value));
    const appInfo = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: activeAppInfo', args: [] });
    check('mobile: activeAppInfo', appInfo.status === 200 && appInfo.json.value?.bundleId === BUNDLE_ID,
      appInfo.json.value?.bundleId ?? '');
    const relaunch = await request('POST', `/session/${sessionId}/execute/sync`, { script: 'mobile: launchApp', args: [] });
    check('mobile: launchApp 重启当前 App', relaunch.status === 200, JSON.stringify(relaunch.json?.value?.error ?? ''));
    await sleep(800);
    const afterRelaunch = await request('GET', `/session/${sessionId}/source`);
    check('重启后仍可交互', afterRelaunch.status === 200 && String(afterRelaunch.json.value).includes('AppiumAUT'));

    // ---- 宿主侧设备管理（simctl）----
    const pushPayload = Buffer.from('e2e push file 你好').toString('base64');
    mgmt = await request('POST', `/session/${sessionId}/appium/device/push_file`, {
      path: `@${BUNDLE_ID}/Documents/e2e.txt`, payload: pushPayload,
    });
    check('宿主 push_file', mgmt.status === 200, JSON.stringify(mgmt.json?.value?.error ?? ''));
    mgmt = await request('POST', `/session/${sessionId}/appium/device/pull_file`, {
      path: `@${BUNDLE_ID}/Documents/e2e.txt`,
    });
    check('宿主 pull_file', mgmt.status === 200 && mgmt.json.value === pushPayload);
    mgmt = await request('POST', `/session/${sessionId}/appium/device/app_installed`, { bundleId: 'com.apple.mobilesafari' });
    check('宿主 isAppInstalled（其他 App）', mgmt.status === 200 && mgmt.json.value === true);
    mgmt = await request('POST', `/session/${sessionId}/appium/device/app_installed`, { bundleId: 'com.nope.missing' });
    check('宿主 isAppInstalled（未安装）', mgmt.status === 200 && mgmt.json.value === false);
    mgmt = await request('POST', `/session/${sessionId}/appium/device/app_state`, { bundleId: 'com.apple.mobilesafari' });
    check('宿主 app_state（其他 App）', mgmt.status === 200 && (mgmt.json.value === 1 || mgmt.json.value === 3),
      String(mgmt.json.value));

    mgmt = await request('POST', `/session/${sessionId}/appium/start_recording_screen`);
    check('开始录屏', mgmt.status === 200);
    await sleep(1500);
    mgmt = await request('POST', `/session/${sessionId}/appium/stop_recording_screen`);
    check('停止录屏返回 mp4', mgmt.status === 200 && (mgmt.json.value?.length ?? 0) > 1000,
      `${mgmt.json.value?.length ?? 0} base64 字符`);

    mgmt = await request('POST', `/session/${sessionId}/appium/device/background_app`, { seconds: 1 });
    check('宿主 backgroundApp', mgmt.status === 200, JSON.stringify(mgmt.json?.value?.error ?? ''));
    const afterBg = await request('GET', `/session/${sessionId}/source`);
    check('后台恢复后仍可交互', afterBg.status === 200 && String(afterBg.json.value).includes('AppiumAUT'));

    const removed = await request('DELETE', `/session/${sessionId}`);
    check('删除会话', removed.status === 200);
  } catch (error) {
    // finally 里的 process.exit 会吞掉未处理的 rejection，必须在此打印失败原因
    aborted = true;
    console.error('E2E 失败:', error.stack || error.message);
  } finally {
    if (!keep) {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await Promise.race([
          new Promise((resolve) => child.once('exit', resolve)),
          sleep(3000),
        ]);
      }
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    const passed = checks.filter((c) => c.pass).length;
    const allPassed = !aborted && checks.length > 0 && passed === checks.length;
    console.log(`\n结果: ${passed}/${checks.length} 通过${aborted ? '（异常中断）' : ''} ${allPassed ? '✅ PASS' : '❌ FAIL'}`);
    if (!allPassed) {
      console.log('\n—— bridge 日志（末 60 行）——');
      console.log(childLog.split('\n').slice(-60).join('\n'));
    }
    process.exit(allPassed ? 0 : 1);
  }
}

main().catch((error) => {
  console.error('E2E 失败:', error.stack || error.message);
  process.exit(1);
});
