#!/usr/bin/env node
/** DSL 回归：循环作用域 / 运算符校验 / 引号定位 */
import assert from 'node:assert/strict';
import { parseScript, stepsToDSL, expandVariables } from './iua_dsl.js';
import { runSteps } from './iua_runner.js';

const loopCases = [
  ['断言属性 id=slider.demo value 等于 50', 2],
  ['断言显示 id=btn.submit', 2],
  ['页面源码', 2],
  ['元素截图 id=btn.submit a.png', 2],
  ['滚动到顶', 2],
  ['上滑 300', 2],
];
for (const [body, expected] of loopCases) {
  const steps = parseScript(`循环 2\n${body}\n结束循环`);
  assert.equal(steps.length, expected, `循环内 ${body} 应生成 ${expected} 步，实际 ${steps.length}`);
}

assert.equal(parseScript('断言值 slider.demo contains 50')[0].kind, 'value_contains');
assert.equal(parseScript('断言值 slider.demo 等于 50')[0].kind, 'value_equals');
assert.throws(() => parseScript('断言值 slider.demo 乱写 50'), /包含\/等于/);

const quoted = parseScript('点击 "xpath=//XCUIElementTypeButton[@name=\'btn.counter\']"');
assert.equal(quoted[0].params.using, 'xpath');
assert.equal(quoted[0].params.value, '//XCUIElementTypeButton[@name=\'btn.counter\']');

const quotedAssert = parseScript('断言文本 "predicate=type == \'XCUIElementTypeButton\'" 包含 点我');
assert.equal(quotedAssert[0].locator.using, '-ios predicate string');
assert.equal(quotedAssert[0].value, '点我');

const waitCases = [
  ['等待出现', 'appear'], ['等待消失', 'disappear'], ['等待显示', 'visible'], ['等待隐藏', 'hidden'],
  ['等待可用', 'enabled'], ['等待不可用', 'disabled'], ['等待选中', 'selected'],
  ['等待取消选中', 'unselected'], ['等待聚焦', 'focused'], ['等待失焦', 'unfocused'],
];
for (const [command, state] of waitCases) {
  const steps = parseScript(`${command} id=btn.counter 5`);
  assert.equal(steps[0].action, 'wait_for_element');
  assert.equal(steps[0].params.state, state);
  assert.equal(steps[0].params.timeout, 5);

  const bare = parseScript(`${command} btn.counter`)[0];
  assert.equal(bare.action, 'wait_for');
  assert.equal(bare.params.state, state);
}
const generatedWait = stepsToDSL([{ action: 'wait_for_element', using: 'accessibility id', value: 'btn.counter', state: 'visible', timeout: 5 }]);
assert.equal(parseScript(generatedWait)[0].params.state, 'visible');
assert.throws(() => parseScript('滑动 0 0 Infinity 100'), /四个数字/);
assert.throws(() => parseScript('捏合 0 0 NaN 100'), /四个数字/);

const waitText = parseScript('等待文本 "predicate=type == \'XCUIElementTypeStaticText\'" 包含 "Count: 2" 5')[0];
assert.equal(waitText.action, 'wait_for_attribute');
assert.equal(waitText.params.using, '-ios predicate string');
assert.equal(waitText.params.attribute, 'text');
assert.equal(waitText.params.operator, 'contains');
assert.equal(waitText.params.expected, 'Count: 2');
assert.equal(waitText.params.timeout, 5);
const waitAttribute = parseScript('等待属性 slider.demo value 等于 50 3')[0];
assert.equal(waitAttribute.params.using, 'accessibility id');
assert.equal(waitAttribute.params.attribute, 'value');
assert.equal(waitAttribute.params.expected, '50');
assert.equal(waitAttribute.params.timeout, 3);
assert.equal(parseScript('等待文本 field.input 等于 ""')[0].params.expected, '');
assert.throws(() => parseScript('等待文本 field.input 包含 ""'), /不能为空/);
assert.throws(() => parseScript('等待属性 slider.demo value 乱写 50'), /参数格式/);
const generatedAttributeWait = stepsToDSL([{ action: 'wait_for_attribute', using: 'accessibility id', value: 'label.counter', attribute: 'text', operator: 'contains', expected: 'Count: 2', timeout: 5 }]);
assert.equal(parseScript(generatedAttributeWait)[0].params.expected, 'Count: 2');

const hashText = parseScript('输入 field.input 订单#123 # 行尾注释');
assert.equal(hashText.at(-1).params.text, '订单#123');
const hashXPath = parseScript('点击 "xpath=//XCUIElementTypeButton[@name=\'row#1\']"')[0];
assert.equal(hashXPath.params.value, '//XCUIElementTypeButton[@name=\'row#1\']');
const escapedQuote = parseScript('点击 "name=说\\"你好\\""')[0];
assert.equal(escapedQuote.params.value, '说"你好"');
assert.equal(parseScript('输入 field.input don\'t stop # 注释').at(-1).params.text, "don't stop");
assert.throws(() => parseScript('点击 "未闭合'), /引号未闭合/);
assert.throws(() => parseScript('循环 100\n循环 100\n循环 100\n探活\n结束循环\n结束循环\n结束循环'), /10000 步上限/);
assert.throws(() => parseScript(Array(17).fill('循环 1').join('\n')), /16 层/);
assert.throws(() => parseScript('循环 1.5\n探活\n结束循环'), /正整数/);
assert.throws(() => parseScript('循环 2x\n探活\n结束循环'), /正整数/);
assert.equal(expandVariables('${rand-9999}').length, 256);
assert.equal(expandVariables('${rand-0}'), '');
assert.equal(parseScript('性能开始 0.01')[0].params.interval, 0.1);
assert.equal(parseScript('性能标记 "提交完成"')[0].params.label, '提交完成');
assert.equal(parseScript('性能结束')[0].action, 'perf_stop');
assert.throws(() => parseScript('性能标记 ""'), /非空名称/);
assert.throws(() => parseScript('旋转 斜屏'), /横屏\/竖屏/);
assert.equal(parseScript('无障碍检查 1')[0].params.maxIssues, 1);
assert.equal(parseScript('无障碍检查 999')[0].params.maxIssues, 500);
const look = parseScript('断言外观 home -5 300')[0];
assert.equal(look.threshold, 0);
assert.equal(look.pixelTolerance, 255);

const retryStep = parseScript('重试 3 0.01 断言存在 btn.counter')[0];
assert.deepEqual(retryStep.retry, { maxAttempts: 3, interval: 0.01 });
assert.equal(parseScript('探活\n重试 2 断言存在 btn.counter')[1].line, 2);
assert.throws(() => parseScript('重试 0 探活'), /1~5/);
assert.throws(() => parseScript('重试 2 重试 2 探活'), /不能嵌套/);
assert.throws(() => parseScript('重试 2 输入 field.input 文本'), /展开为一步/);
let retryCalls = 0;
const retryOutcome = await runSteps([retryStep], async () => ({ ok: ++retryCalls >= 2 }));
assert.equal(retryOutcome.ok, true);
assert.equal(retryCalls, 2);
assert.equal(retryOutcome.results[0].attempts, 2);
let exhaustedCalls = 0;
const exhaustedOutcome = await runSteps([retryStep], async () => { exhaustedCalls++; return { ok: false, error: '仍不存在' }; });
assert.equal(exhaustedOutcome.ok, false);
assert.equal(exhaustedCalls, 3);
assert.match(exhaustedOutcome.results[0].detail, /3 次尝试均失败/);
const actionRetry = parseScript('重试 2 0 探活')[0];
let actionCalls = 0;
const actionOutcome = await runSteps([actionRetry], async () => ({ ok: ++actionCalls === 2 }));
assert.equal(actionOutcome.ok, true);
assert.equal(actionCalls, 2);

const savedVariable = parseScript('保存变量 current label.counter text')[0];
assert.equal(savedVariable.type, 'variable');
assert.equal(savedVariable.name, 'current');
assert.throws(() => parseScript('保存变量 1bad label.counter'), /需要/);
const variableCalls = [];
const variableOutcome = await runSteps(parseScript('保存变量 current label.counter text\n输入 field.input 值-${current}\n断言文本 label.counter 包含 ${current}'),
  async (action, params) => {
    variableCalls.push({ action, params });
    if (action === 'find_element' || action === 'element_info') return { ok: true, data: { text: 'Count: 7' } };
    return { ok: true, data: {} };
  });
assert.equal(variableOutcome.ok, true);
assert.equal(variableCalls.find((call) => call.action === 'type_text').params.text, '值-Count: 7');
let missingCalled = false;
const missingOutcome = await runSteps(parseScript('剪贴板 设置 ${missing}'), async () => {
  missingCalled = true;
  return { ok: true };
});
assert.equal(missingOutcome.ok, false);
assert.equal(missingCalled, false);
assert.match(missingOutcome.results[0].detail, /未定义变量: missing/);
const setVariable = parseScript('设置变量 prefix "订单 001"')[0];
assert.equal(setVariable.type, 'set_variable');
assert.equal(setVariable.value, '订单 001');
let clipboardText = null;
const setOutcome = await runSteps(parseScript('设置变量 prefix 订单\n剪贴板 设置 ${prefix}-001'),
  async (action, params) => {
    if (action === 'clipboard_set') clipboardText = params.text;
    return { ok: true, data: {} };
  });
assert.equal(setOutcome.ok, true);
assert.equal(clipboardText, '订单-001');
assert.equal(parseScript('设置变量 empty ""')[0].value, '');
// 计算变量：仅支持 + - * / % 与括号，不使用 eval
const calcStep = parseScript('计算变量 total 1 + 2 * 3')[0];
assert.equal(calcStep.type, 'calc_variable');
assert.equal(calcStep.expression, '1 + 2 * 3');
assert.equal(parseScript('计算变量 total (1 + 2) * 3')[0].expression, '(1 + 2) * 3');
let calcText = null;
const calcOutcome = await runSteps(parseScript('设置变量 base 10\n计算变量 total ${base} * 2 + 5\n剪贴板 设置 ${total}'),
  async (action, params) => {
    if (action === 'clipboard_set') calcText = params.text;
    return { ok: true, data: {} };
  });
assert.equal(calcOutcome.ok, true);
assert.equal(calcText, '25');
assert.equal(calcOutcome.results[1].detail, 'total=25');
const calcFormat = await runSteps(parseScript('计算变量 a 0.1 + 0.2\n计算变量 b -5 + 2\n计算变量 c 7 % 4\n计算变量 d "${a} * 10"'),
  async () => ({ ok: true, data: {} }));
assert.equal(calcFormat.ok, true);
assert.deepEqual(calcFormat.results.map((r) => r.detail), ['a=0.3', 'b=-3', 'c=3', 'd=3']);
// 解析期只校验语法，不因运行时占位符为 0 误判除零
assert.equal(parseScript('计算变量 y 10 / ${x}')[0].expression, '10 / ${x}');
assert.throws(() => parseScript('计算变量'), /需要 <名称> <表达式>/);
assert.throws(() => parseScript('计算变量 1bad 1 + 1'), /需要 <名称> <表达式>/);
assert.throws(() => parseScript('计算变量 x 1 +'), /表达式无效/);
assert.throws(() => parseScript('计算变量 x (1 + 2'), /缺少右括号/);
assert.throws(() => parseScript('计算变量 x 2 ^ 3'), /不支持的字符/);
const calcBadVar = await runSteps(parseScript('设置变量 s 文本\n计算变量 n ${s} + 1'), async () => ({ ok: true, data: {} }));
assert.equal(calcBadVar.ok, false);
assert.match(calcBadVar.results[1].detail, /表达式计算失败/);
const calcDivZero = await runSteps(parseScript('计算变量 n 5 / 0'), async () => ({ ok: true, data: {} }));
assert.equal(calcDivZero.ok, false);
assert.match(calcDivZero.results[0].detail, /除数为 0/);
const extract = parseScript('提取变量 count label.counter text "Count: (\\d+)"')[0];
assert.equal(extract.type, 'extract_variable');
assert.equal(extract.pattern, 'Count: (\\d+)');
assert.throws(() => parseScript('提取变量 count label.counter text "("'), /正则无效/);
let extractedText = null;
const extractOutcome = await runSteps(parseScript('提取变量 count label.counter text "Count: (\\d+)"\n剪贴板 设置 ${count}'),
  async (action, params) => {
    if (action === 'find_element') return { ok: true, data: { text: 'Count: 42' } };
    if (action === 'clipboard_set') extractedText = params.text;
    return { ok: true, data: {} };
  });
assert.equal(extractOutcome.ok, true);
assert.equal(extractedText, '42');
const noMatchOutcome = await runSteps(parseScript('提取变量 count label.counter text "Number: (\\d+)"'),
  async () => ({ ok: true, data: { text: 'Count: 42' } }));
assert.equal(noMatchOutcome.ok, false);
assert.match(noMatchOutcome.results[0].detail, /正则未匹配/);
const optionalStep = parseScript('可选 点击 btn.close')[0];
assert.equal(optionalStep.optional, true);
const optionalOutcome = await runSteps(parseScript('可选 断言存在 missing\n探活'), async (action) => (
  action === 'ping' ? { ok: true, data: {} } : { ok: false, error: '不存在' }
));
assert.equal(optionalOutcome.ok, true);
assert.equal(optionalOutcome.skipped, 1);
assert.equal(optionalOutcome.results[0].skipped, true);
assert.equal(optionalOutcome.results[1].pass, true);
assert.match(optionalOutcome.results[0].detail, /可选步骤已跳过/);
const countAssert = parseScript('断言数量 class=UIButton 等于 2')[0];
assert.equal(countAssert.kind, 'count_equals');
assert.throws(() => parseScript('断言数量 class=UIButton 等于 -1'), /非负整数/);
const countOutcome = await runSteps(parseScript('断言数量 class=UIButton 等于 2\n断言数量 class=UIButton 至少 1\n断言数量 class=UIButton 至多 2'),
  async () => ({ ok: true, data: { count: 2, elements: [{}, {}] } }));
assert.equal(countOutcome.ok, true);
const countFail = await runSteps(parseScript('断言数量 class=UIButton 至少 3'),
  async () => ({ ok: true, data: { count: 2, elements: [{}, {}] } }));
assert.equal(countFail.ok, false);
assert.match(countFail.results[0].detail, /实际数量=2/);
assert.equal(parseScript('断言未选中 switch.demo')[0].kind, 'unselected');
assert.equal(parseScript('断言聚焦 field.input')[0].kind, 'focused');
assert.equal(parseScript('断言失焦 field.input')[0].kind, 'unfocused');
const stateOutcome = await runSteps(parseScript('断言未选中 switch.demo\n断言聚焦 field.input'),
  async () => ({ ok: true, data: { selected: false, focused: true } }));
assert.equal(stateOutcome.ok, true);

// 单步执行异常（send reject / 正则非法 / 写盘失败）必须隔离为一步失败，不能中断整个脚本
const throwOutcome = await runSteps(parseScript('探活\n断言存在 label.ok\n探活'), async (action) => {
  if (action === 'element_info') throw new Error('socket 已断开');
  return { ok: true, data: {} };
});
assert.equal(throwOutcome.ok, false);
assert.equal(throwOutcome.results.length, 2);
assert.equal(throwOutcome.results[0].pass, true);
assert.equal(throwOutcome.results[1].pass, false);
assert.equal(throwOutcome.results[1].aborted, true);
assert.match(throwOutcome.results[1].detail, /执行异常.*socket 已断开/);

// 异常也参与重试：首次抛错、第二次成功应记为通过
let flakyCalls = 0;
const flakyOutcome = await runSteps(parseScript('重试 2 0.1 探活'), async () => {
  flakyCalls++;
  if (flakyCalls === 1) throw new Error('瞬时断开');
  return { ok: true, data: {} };
});
assert.equal(flakyOutcome.ok, true);
assert.equal(flakyOutcome.results[0].attempts, 2);

// 失败继续模式：单步失败不中断，报告保留全部结果且整体仍为失败
const keepGoing = await runSteps(parseScript('断言存在 missing\n探活\n断言文本 label.x 等于 ok'), async (action, params = {}) => {
  if (action === 'element_info') {
    return params.identifier === 'missing' ? { ok: false, error: '不存在' } : { ok: true, data: { text: 'ok' } };
  }
  return { ok: true, data: {} };
}, undefined, { continueOnFailure: true });
assert.equal(keepGoing.ok, false);
assert.equal(keepGoing.total, 3);
assert.equal(keepGoing.results.length, 3);
assert.equal(keepGoing.results[0].pass, false);
assert.equal(keepGoing.results[0].aborted, false);
assert.equal(keepGoing.results[1].pass, true);
assert.equal(keepGoing.results[2].pass, true);

// 默认仍是失败即停
const failFast = await runSteps(parseScript('断言存在 missing\n探活'), async (action) => (
  action === 'element_info' ? { ok: false, error: '不存在' } : { ok: true, data: {} }
));
assert.equal(failFast.results.length, 1);
assert.equal(failFast.results[0].aborted, true);

// 失败继续同样适用于变量替换失败
const keepVar = await runSteps(parseScript('剪贴板 设置 ${missing}\n探活'), async () => ({ ok: true, data: {} }), undefined, { continueOnFailure: true });
assert.equal(keepVar.ok, false);
assert.equal(keepVar.results.length, 2);
assert.equal(keepVar.results[0].pass, false);
assert.equal(keepVar.results[1].pass, true);

// 进度回调抛错不影响执行结果
const progressOutcome = await runSteps(parseScript('探活'), async () => ({ ok: true, data: {} }), () => {
  throw new Error('UI 回调异常');
});
assert.equal(progressOutcome.ok, true);

// 正则非法（手工构造步骤绕过解析器校验）同样只失败一步
const badRegexOutcome = await runSteps([{
  type: 'variable', name: 'n', locator: { using: 'accessibility id', value: 'label.counter' },
  attribute: 'text', pattern: '(', line: 1,
}], async () => ({ ok: true, data: { text: 'x' } }));
assert.equal(badRegexOutcome.ok, false);
assert.match(badRegexOutcome.results[0].detail, /执行异常/);

// ---- 条件块：如果 <断言> … [否则 …] 结束如果 ----
const ifSteps = parseScript('如果 断言存在 btn.next\n点击 btn.next\n否则\n点击 btn.retry\n结束如果');
assert.equal(ifSteps.length, 1);
assert.equal(ifSteps[0].type, 'if');
assert.equal(ifSteps[0].branches.length, 1);
assert.equal(ifSteps[0].branches[0].condition.kind, 'exists');
assert.equal(ifSteps[0].branches[0].body.length, 1);
assert.equal(ifSteps[0].else.length, 1);
assert.equal(parseScript('循环 2\n如果 断言存在 btn.a\n探活\n结束如果\n结束循环').length, 2);

const branchLog = [];
let elseExists = true;
const ifSend = async (action, params = {}) => {
  branchLog.push(`${action}:${params.identifier ?? params.value ?? ''}`);
  if (action === 'element_info') return { ok: elseExists, data: {} };
  return { ok: true, data: {} };
};
const ifTrue = await runSteps(parseScript('如果 断言存在 btn.next\n点击 btn.next\n否则\n点击 btn.retry\n结束如果'), ifSend);
assert.equal(ifTrue.ok, true);
assert.equal(ifTrue.total, 1);
assert.equal(ifTrue.results[0].kind, 'condition');
assert.match(ifTrue.results[0].detail, /条件成立/);
assert.deepEqual(branchLog.filter((x) => x.startsWith('tap_view:')), ['tap_view:btn.next']);

branchLog.length = 0;
elseExists = false;
const ifFalse = await runSteps(parseScript('如果 断言存在 btn.next\n点击 btn.next\n否则\n点击 btn.retry\n结束如果'), ifSend);
assert.equal(ifFalse.ok, true);
assert.match(ifFalse.results[0].detail, /条件不成立/);
assert.deepEqual(branchLog.filter((x) => x.startsWith('tap_view:')), ['tap_view:btn.retry']);

// 多分支链：按顺序求值，命中第一个成立的条件
const chainSteps = parseScript('如果 断言存在 a\n点击 a\n否则如果 断言存在 b\n点击 b\n否则\n点击 c\n结束如果');
assert.equal(chainSteps.length, 1);
assert.equal(chainSteps[0].branches.length, 2);
assert.equal(chainSteps[0].else.length, 1);
const chainLog = [];
const chainOutcome = await runSteps(chainSteps, async (action, params = {}) => {
  chainLog.push(`${action}:${params.identifier ?? params.value ?? '?'}`);
  if (action === 'element_info') return { ok: params.identifier === 'b', data: {} };
  return { ok: true, data: {} };
});
assert.equal(chainOutcome.ok, true);
assert.match(chainOutcome.results[0].detail, /第 2 个条件成立/);
assert.deepEqual(chainLog.filter((x) => x.startsWith('tap_view:')), ['tap_view:b']);

// 全部条件不命中 → 否则 分支
const chainElse = await runSteps(chainSteps, async (action, params = {}) => {
  if (action === 'element_info') return { ok: false, error: '不存在' };
  return { ok: true, data: {} };
});
assert.equal(chainElse.ok, true);
assert.match(chainElse.results[0].detail, /条件不成立/);

// `否则 如果` 与 `否则如果` 等价
assert.equal(parseScript('如果 断言存在 a\n探活\n否则 如果 断言存在 b\n探活\n结束如果')[0].branches.length, 2);

assert.throws(() => parseScript('否则如果 断言存在 a'), /否则如果 没有匹配/);
assert.throws(() => parseScript('如果 断言存在 a\n否则\n否则如果 断言存在 b\n结束如果'), /不能出现在 否则 之后/);
assert.throws(() => parseScript('如果 断言存在 a\n否则 点击 b\n结束如果'), /否则 后不能带内容/);

const noElse = await runSteps(parseScript('如果 断言存在 missing\n探活\n结束如果'), async (action) => (
  action === 'element_info' ? { ok: false, error: '不存在' } : { ok: true, data: {} }
));
assert.equal(noElse.ok, true);
assert.match(noElse.results[0].detail, /无否则分支/);

// 未命中分支的变量不参与替换：else 分支里的未定义变量不能导致失败
const lazyBranch = await runSteps(parseScript('如果 断言存在 missing\n输入 id=field.input ${undefinedVar}\n否则\n探活\n结束如果'), async (action) => (
  action === 'element_info' ? { ok: false, error: '不存在' } : { ok: true, data: {} }
));
assert.equal(lazyBranch.ok, true);

// 命中分支照常替换变量
let typedText = null;
const trueBranch = await runSteps(parseScript('设置变量 name 小明\n如果 断言存在 btn.a\n输入 id=field.input ${name}\n结束如果'), async (action, params = {}) => {
  if (action === 'element_info') return { ok: true, data: {} };
  if (action === 'element_action' && params.action === 'send_keys') typedText = params.text;
  return { ok: true, data: {} };
});
assert.equal(trueBranch.ok, true);
assert.equal(typedText, '小明');

// 分支内步骤失败时，条件块整体失败并给出行号与原因
const branchFail = await runSteps(parseScript('如果 断言存在 btn.a\n点击 btn.b\n结束如果\n探活'), async (action, params = {}) => {
  if (action === 'element_info') return { ok: true, data: {} };
  if (action === 'tap_view' && params.identifier === 'btn.b') return { ok: false, error: '元素不可点击' };
  return { ok: true, data: {} };
});
assert.equal(branchFail.ok, false);
assert.equal(branchFail.results.length, 1);
assert.equal(branchFail.results[0].pass, false);
assert.match(branchFail.results[0].detail, /分支第 1 步失败.*元素不可点击/);

// 嵌套条件块
const nestedIf = await runSteps(parseScript('如果 断言存在 a\n如果 断言存在 b\n探活\n结束如果\n结束如果'), async () => ({ ok: true, data: {} }));
assert.equal(nestedIf.ok, true);

assert.throws(() => parseScript('否则'), /否则 没有匹配/);
assert.throws(() => parseScript('如果 断言存在 a\n否则\n否则\n结束如果'), /否则 重复/);
assert.throws(() => parseScript('结束如果'), /结束如果 没有匹配/);
assert.throws(() => parseScript('如果 断言存在 a\n探活'), /如果 未闭合/);
assert.throws(() => parseScript('如果 点击 btn.a\n结束如果'), /单条断言/);
assert.throws(() => parseScript('如果 断言存在 a\n循环 2\n结束如果'), /结束如果 与第 \d+ 行的 循环 不匹配/);
assert.throws(() => parseScript('如果 断言存在 a\n结束循环'), /结束循环 与第 \d+ 行的 如果 不匹配/);
assert.throws(() => parseScript('如果 重试 2 断言存在 a\n结束如果'), /重试命令不能嵌套/);
assert.throws(() => parseScript(Array(17).fill('如果 断言存在 a').join('\n')), /16 层/);

console.log('DSL 回归通过（循环/定位/等待/重试/可选步骤/变量/计算变量/数量与状态断言/条件块/异常隔离）');
