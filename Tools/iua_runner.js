/**
 * IUIAuto 脚本执行器（共享模块）
 * 供 run_script.js（CLI）与 gui_server.js（GUI）复用：
 * 输入 parseScript 产出的步骤数组 + send 函数，逐条执行并回调进度。
 */

/**
 * @param {Array} steps parseScript() 输出的步骤
 * @param {Function} send (action, params, timeoutSec?) => Promise<{ok, data?, error?}>
 * @param {Function} [onProgress] 可选 (result) => void
 *   result: { index, total, line, kind: 'action'|'shot'|'assert',
 *             desc, pass, detail, aborted }
 * @param {Object} [opts] { shotSaver: async (file, dataUrlBase64) => void,
 *                            textSaver: async (file, text) => void }
 * @returns {Promise<{passed:number, total:number, ok:boolean, results:Array}>}
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evalArithmetic } from './iua_dsl.js';

const BASELINE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'baselines');

function substituteVariables(value, variables) {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (placeholder, name) => {
      if (!Object.hasOwn(variables, name)) throw new Error(`未定义变量: ${name}`);
      return variables[name];
    });
  }
  if (Array.isArray(value)) return value.map((item) => substituteVariables(item, variables));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substituteVariables(item, variables)]));
  }
  return value;
}

const MAX_IF_DEPTH = 8;
const sleepSeconds = (s) => new Promise((r) => setTimeout(r, s * 1000));

export async function runSteps(steps, send, onProgress = () => {}, opts = {}) {
  const results = [];
  const variables = Object.create(null);
  const total = steps.length;
  const continueOnFailure = !!opts.continueOnFailure;
  if (total === 0) {
    return { passed: 0, total: 1, ok: false,
      results: [{ index: 0, total: 1, line: 0, kind: 'script', desc: '空脚本：没有可执行步骤',
        pass: false, detail: '请至少添加一条动作或断言', attempts: 1, durationMs: 0, aborted: true }] };
  }
  // 进度回调属于调用方的 UI/日志逻辑，抛错不应中断脚本执行
  let progressWarned = false;
  const notify = (result) => {
    try {
      onProgress(result);
    } catch (error) {
      if (!progressWarned) {
        progressWarned = true;
        console.error(`进度回调异常（已忽略，继续执行）: ${error.message}`);
      }
    }
  };

  for (let i = 0; i < steps.length; i++) {
    const result = await executeStepWithRetry(steps[i], send, opts, variables, 0);
    result.index = i;
    result.total = total;
    results.push(result);
    notify(result);
    if (!result.pass && !result.skipped) {
      // 可选步骤跳过并继续；默认必需步骤失败即停，失败继续模式则记失败后继续
      if (continueOnFailure) {
        result.aborted = false;
      } else {
        result.aborted = true;
        break;
      }
    }
    await sleepSeconds(0.15);
  }

  const passed = results.filter((r) => r.pass).length;
  const skipped = results.filter((r) => r.skipped).length;
  const allPass = total > 0 && results.length === total && results.every((r) => r.pass || r.skipped);
  return { passed, total, skipped, ok: allPass, results };
}

/** 执行单条步骤（不含重试/可选语义）；任何异常都转为这一步失败 */
async function executeStep(step, send, opts, variables, depth) {
  let pass = false, detail = '', desc = '', kind = 'action';
  try {
    if (step.type === 'set_variable') {
      kind = 'variable';
      desc = `设置变量 ${step.name}`;
      variables[step.name] = step.value;
      pass = true;
      detail = `${step.name}="${step.value}"`;
    } else if (step.type === 'calc_variable') {
      kind = 'variable';
      desc = `计算变量 ${step.name}`;
      try {
        const value = evalArithmetic(step.expression);
        variables[step.name] = String(value);
        pass = true;
        detail = `${step.name}=${variables[step.name]}`;
      } catch (error) {
        detail = `表达式计算失败: ${error.message}（${step.expression}）`;
      }
    } else if (step.type === 'variable' || step.type === 'extract_variable') {
      kind = 'variable';
      desc = `${step.type === 'extract_variable' ? '提取变量' : '保存变量'} ${step.name} ${step.locator?.value ?? ''}.${step.attribute}`;
      const locator = step.locator ?? {};
      const r = await send('find_element', {
        using: locator.using ?? 'accessibility id', value: locator.value, index: locator.index ?? 0,
      }, 20);
      if (!r.ok) {
        detail = r.error || '元素不存在';
      } else {
        let actual = r.data?.[step.attribute];
        if (actual === undefined) {
          const attrResult = await send('element_action', {
            using: locator.using ?? 'accessibility id', value: locator.value, index: locator.index ?? 0,
            action: 'get_attribute', attribute: step.attribute,
          }, 20);
          actual = attrResult.ok ? attrResult.data?.value : undefined;
        }
        if (actual === undefined || actual === null) {
          detail = `属性 ${step.attribute} 不存在`;
        } else {
          const text = typeof actual === 'object' ? JSON.stringify(actual) : String(actual);
          let extracted = text;
          if (step.pattern) {
            const match = new RegExp(step.pattern, 'u').exec(text);
            if (!match) {
              return { pass: false, detail: `正则未匹配: ${step.pattern}（实际 "${text}"）`, desc, kind };
            }
            extracted = match[1] ?? match[0];
          }
          variables[step.name] = extracted;
          pass = true;
          detail = `${step.name}="${extracted}"`;
        }
      }
    } else if (step.type === 'action') {
      kind = 'action';
      desc = `${step.action} ${JSON.stringify(step.params)}`;
      // 等待类动作可能超过 send 的默认 20s；把 App 端 timeout 一起传下去
      let sendTimeout;
      if (step.action === 'wait') {
        sendTimeout = Math.min(120, Math.max(20, (Number(step.params?.seconds) || 1) + 5));
      } else if (step.action === 'wait_for' || step.action === 'wait_for_element' || step.action === 'wait_for_attribute') {
        sendTimeout = Math.min(120, Math.max(20, (Number(step.params?.timeout) || 10) + 5));
      } else if (step.action === 'perf_stop') {
        sendTimeout = 60;
      }
      const r = await send(step.action, step.params, sendTimeout);
      pass = r.ok;
      detail = r.ok ? '' : (r.error || '失败');
    } else if (step.type === 'shot') {
      kind = 'shot';
      desc = `截图 → ${step.file}`;
      const r = await send('screenshot', step.params);
      pass = r.ok;
      if (r.ok && opts.shotSaver) {
        // 写盘异常（磁盘满/路径非法）不应中断整个脚本执行
        try {
          if (!r.data?.image) throw new Error('截图数据为空');
          await opts.shotSaver(step.file, r.data.image);
          detail = `${Math.round(r.data.width)}x${Math.round(r.data.height)}`;
        } catch (e) {
          detail = `截图数据获取成功但保存失败: ${e.message}`;
        }
      } else if (!r.ok) {
        detail = r.error || '失败';
      }
    } else if (step.type === 'source') {
      kind = 'action';
      desc = `页面源码${step.file ? ` → ${step.file}` : ''}`;
      const r = await send('page_source', {}, 30);
      pass = r.ok;
      if (r.ok) {
        const source = r.data?.source ?? '';
        detail = `${source.length} 字节`;
        if (step.file && (opts.textSaver || opts.shotSaver)) {
          try {
            if (opts.textSaver) {
              await opts.textSaver(step.file, source);
            } else {
              // 兼容旧调用方：文本按 UTF-8 转 base64 后复用 shotSaver 写盘
              await opts.shotSaver(step.file, Buffer.from(source, 'utf8').toString('base64'));
            }
            detail += ` → ${step.file}`;
          } catch (e) {
            detail += `（保存失败: ${e.message}）`;
          }
        }
      } else {
        detail = r.error || '页面源码获取失败';
      }
    } else if (step.type === 'element_shot') {
      kind = 'shot';
      desc = `元素截图 ${step.locator?.using ?? ''}=${step.locator?.value ?? ''} → ${step.file}`;
      const r = await send('element_screenshot', step.locator ?? {}, 30);
      pass = r.ok;
      if (r.ok && opts.shotSaver) {
        try {
          if (!r.data?.image) throw new Error('截图数据为空');
          await opts.shotSaver(step.file, r.data.image);
          detail = `${Math.round(r.data.width)}x${Math.round(r.data.height)}`;
        } catch (e) {
          detail = `截图数据获取成功但保存失败: ${e.message}`;
        }
      } else if (!r.ok) {
        detail = r.error || '失败';
      }
    } else if (step.type === 'look') {
      kind = 'assert';
      desc = `断言外观 ${step.name}（阈值 ${step.threshold}%）`;
      const a = await runLookAssert(step, send);
      pass = a.pass;
      detail = a.detail;
    } else if (step.type === 'assert') {
      kind = 'assert';
      desc = step.locator
        ? `断言 ${step.kind} ${step.locator.using}=${step.locator.value} ${step.attribute ?? ''} ${step.value ?? ''}`.trim()
        : `断言 ${step.kind} ${step.identifier} ${step.value ?? ''}`.trim();
      const a = await runAssert(step, send);
      pass = a.pass;
      detail = a.detail;
    } else if (step.type === 'if') {
      const a = await executeIf(step, send, opts, variables, depth);
      pass = a.pass;
      detail = a.detail;
      desc = a.desc;
      kind = a.kind;
    }
  } catch (error) {
    // 单步执行异常（send 实现 reject、正则非法、写盘失败等）隔离为这一步失败，
    // 不能让整个脚本崩溃而丢失后续报告
    pass = false;
    detail = `执行异常: ${error?.message ?? error}`;
    if (!desc) desc = `${step.type} 执行异常`;
  }
  return { pass, detail, desc, kind };
}

function conditionLabel(condition = {}) {
  const target = condition.locator
    ? `${condition.locator.using ?? ''}=${condition.locator.value ?? ''}`
    : (condition.identifier ?? '');
  return `断言 ${condition.kind ?? ''} ${target}`.trim();
}

/** 条件块：依次求值，执行第一个命中的分支；分支结果汇总为一步，避免打乱顶层报告 */
async function executeIf(step, send, opts, variables, depth) {
  if (depth >= MAX_IF_DEPTH) {
    return { pass: false, kind: 'condition', desc: '如果 条件块', detail: `条件块嵌套超过 ${MAX_IF_DEPTH} 层` };
  }
  // 兼容旧的单条件形状 { condition, then, else }
  const branches = step.branches ?? [{ condition: step.condition, body: step.then ?? [] }];
  const elseBranch = step.else ?? [];
  const desc = branches.length > 1
    ? `如果 ${conditionLabel(branches[0]?.condition)} 等 ${branches.length} 个条件`
    : `如果 ${conditionLabel(branches[0]?.condition)}`;

  const runBranch = async (branch, label) => {
    if (branch.length === 0) return { pass: true, detail: `${label}，无分支需要执行` };
    let executed = 0;
    let skipped = 0;
    let failed = null;
    for (const inner of branch) {
      const r = await executeStepWithRetry(inner, send, opts, variables, depth + 1);
      executed++;
      if (r.skipped) { skipped++; continue; }
      if (!r.pass) { failed = r; break; }
    }
    if (failed) {
      return { pass: false, detail: `${label} → 分支第 ${executed} 步失败（L${failed.line}）: ${failed.detail}` };
    }
    return { pass: true, detail: `${label} → 执行 ${executed} 步${skipped ? `（跳过 ${skipped} 步）` : ''}` };
  };

  for (let i = 0; i < branches.length; i++) {
    const branch = branches[i];
    let condition;
    try {
      // 条件与分支都惰性替换变量：未求值/未命中的内容不参与替换
      condition = substituteVariables(branch.condition, variables);
    } catch (error) {
      return { pass: false, kind: 'condition', desc, detail: `第 ${i + 1} 个条件变量替换失败: ${error.message}` };
    }
    const cond = await executeStep(condition, send, opts, variables, depth);
    if (!cond.pass) continue;
    const label = branches.length > 1 ? `第 ${i + 1} 个条件成立` : '条件成立';
    const result = await runBranch(branch.body ?? [], label);
    return { ...result, kind: 'condition', desc };
  }
  if (elseBranch.length === 0) {
    return { pass: true, kind: 'condition', desc, detail: '条件不成立，无否则分支' };
  }
  const result = await runBranch(elseBranch, '条件不成立');
  return { ...result, kind: 'condition', desc };
}

/** 单步 + 变量替换 + 重试 + 可选跳过，返回可直接进入报告的结果 */
async function executeStepWithRetry(step, send, opts, variables, depth) {
  const startedAt = Date.now();
  let prepared;
  try {
    prepared = step.type === 'if' ? step : substituteVariables(step, variables);
  } catch (error) {
    return { index: -1, total: 0, line: step.line, kind: 'variable', desc: '变量替换失败',
      pass: false, detail: error.message, attempts: 1, durationMs: Date.now() - startedAt,
      optional: false, skipped: false, aborted: true };
  }
  const maxAttempts = prepared.retry?.maxAttempts ?? 1;
  const retryInterval = prepared.retry?.interval ?? 0.5;
  let r = { pass: false, detail: '', desc: '', kind: 'action' };
  let attempt = 1;
  for (; attempt <= maxAttempts; attempt++) {
    r = await executeStep(prepared, send, opts, variables, depth);
    if (r.pass) {
      if (attempt > 1) r.detail = `第 ${attempt} 次尝试成功${r.detail ? `：${r.detail}` : ''}`;
      break;
    }
    if (attempt < maxAttempts) await sleepSeconds(retryInterval);
  }
  let detail = r.detail;
  if (!r.pass && maxAttempts > 1) detail = `${detail}（${maxAttempts} 次尝试均失败）`;
  if (!r.pass && prepared.optional) detail = `可选步骤已跳过：${detail}`;
  return { index: -1, total: 0, line: prepared.line, kind: r.kind, desc: r.desc, pass: r.pass,
    detail, attempts: Math.min(attempt, maxAttempts), optional: !!prepared.optional,
    skipped: !!prepared.optional && !r.pass, durationMs: Date.now() - startedAt, aborted: false };
}

async function runAssert(step, send) {
  const { kind, identifier, value } = step;
  const locator = step.locator;
  const using = locator?.using ?? 'accessibility id';
  const locatorValue = locator?.value ?? identifier;

  if (kind === 'count_equals' || kind === 'count_at_least' || kind === 'count_at_most') {
    const r = await send('find_elements', { using, value: locatorValue }, 20);
    if (!r.ok) return { pass: false, detail: r.error || '数量查询失败' };
    const actual = Number(r.data?.count ?? r.data?.elements?.length ?? 0);
    const expected = Number(value);
    const pass = kind === 'count_equals' ? actual === expected
      : kind === 'count_at_least' ? actual >= expected : actual <= expected;
    return { pass, detail: `实际数量=${actual} 期望=${expected}` };
  }

  if (kind === 'exists' || kind === 'missing') {
    const r = locator
      ? await send('find_element', { using, value: locatorValue }, 20)
      : await send('element_info', { identifier });
    return kind === 'exists'
      ? { pass: r.ok, detail: r.ok ? '存在' : '不存在' }
      : { pass: !r.ok, detail: r.ok ? '仍存在' : '不存在' };
  }

  const r = locator
    ? await send('find_element', { using, value: locatorValue }, 20)
    : await send('element_info', { identifier });
  if (!r.ok) return { pass: false, detail: '元素不存在' };
  const data = r.data ?? {};

  if (kind === 'displayed' || kind === 'hidden') {
    const visible = data.visible !== false && data.displayed !== false;
    return kind === 'displayed'
      ? { pass: visible, detail: visible ? '可见' : '不可见' }
      : { pass: !visible, detail: visible ? '仍可见' : '已隐藏' };
  }
  if (kind === 'enabled' || kind === 'disabled') {
    const enabled = data.enabled !== false;
    return kind === 'enabled'
      ? { pass: enabled, detail: enabled ? '可用' : '不可用' }
      : { pass: !enabled, detail: enabled ? '仍可用' : '已禁用' };
  }
  if (kind === 'selected' || kind === 'unselected') {
    const selected = data.selected === true;
    const pass = kind === 'selected' ? selected : !selected;
    return { pass, detail: selected ? '已选中' : '未选中' };
  }
  if (kind === 'focused' || kind === 'unfocused') {
    const focused = data.focused === true;
    const pass = kind === 'focused' ? focused : !focused;
    return { pass, detail: focused ? '已聚焦' : '未聚焦' };
  }
  if (kind === 'attribute_equals' || kind === 'attribute_contains') {
    const attribute = step.attribute ?? '';
    let actual = data[attribute];
    if (actual === undefined) {
      const attrResult = await send('element_action', {
        using, value: locatorValue, action: 'get_attribute', attribute,
      }, 20);
      actual = attrResult.ok ? attrResult.data?.value : undefined;
    }
    const text = String(actual ?? '');
    const pass = kind === 'attribute_equals' ? text === String(value) : text.includes(String(value));
    return { pass, detail: `属性 ${attribute}="${text}" 期望="${value}"` };
  }
  if (kind === 'value_equals' || kind === 'value_contains') {
    // 控件值断言（UISlider/UISwitch 等的 value 字段）
    const v = String(data.value ?? '');
    const pass = kind === 'value_equals' ? v === String(value) : v.includes(String(value));
    return { pass, detail: `实际值="${v}" 期望="${value}"` };
  }
  const text = data.text ?? '';
  return kind === 'text_contains'
    ? { pass: text.includes(value), detail: `实际="${text}"` }
    : { pass: text === value, detail: `实际="${text}" 期望="${value}"` };
}


/** 视觉回归：基线不存在→自动建立并 pass；存在→screenshot_compare */
async function runLookAssert(step, send) {
  if (!existsSync(BASELINE_DIR)) mkdirSync(BASELINE_DIR, { recursive: true });
  const file = join(BASELINE_DIR, step.name.endsWith('.png') ? step.name : step.name + '.png');

  if (!existsSync(file)) {
    // 首次：以当前截图建立基线
    const r = await send('screenshot', { quality: 2 }, 30);
    if (!r.ok) return { pass: false, detail: `基线建立失败: ${r.error}` };
    writeFileSync(file, Buffer.from(r.data.image, 'base64'));
    return { pass: true, detail: `基线已建立 → ${file.split('/').pop()}（${r.data.width | 0}x${r.data.height | 0}）` };
  }

  const baselineBase64 = readFileSync(file).toString('base64');
  const r = await send('screenshot_compare', {
    baseline: baselineBase64,
    thresholdPercent: step.threshold,
    pixelTolerance: step.pixelTolerance ?? 24,
  }, 30);
  if (!r.ok) {
    return { pass: false, detail: r.error || '对比失败' };
  }
  const d = r.data;
  const rect = d.diffRect ? `，区域 x=${d.diffRect.x} y=${d.diffRect.y} w=${d.diffRect.width} h=${d.diffRect.height}` : '';
  return { pass: d.pass !== false, detail: `差异 ${d.diffPercent}% / 阈值 ${d.thresholdPercent}%（${d.diffPixels}/${d.totalPixels} 像素）${rect}` };
}
