/**
 * IUIAuto 脚本 DSL：解析与生成
 *
 * 面向业务测试人员的行式脚本（# 开头为注释，中英命令等价）：
 *
 *   点击    btn.counter            / tap    btn.counter | tap 201 314
 *   双击    201 314                / dtap   201 314
 *   长按    201 314 1.0            / press  201 314 1.0 | press btn.submit
 *   输入    field.input 你好 世界  / type   field.input 你好 世界
 *   清空    field.input            / clear  field.input
 *   滑动    200 600 200 300 [0.4]  / swipe  200 600 200 300
 *   捏合    200 400 150 30         / pinch  200 400 150 30
 *   等待    1                      / wait   1
 *   截图    shot01.png             / shot   shot01.png
 *   断言文本 label.counter 包含 Count: 2   / assert-text id contains|equals text
 *   断言存在  btn.submit           / assert-exists btn.submit
 *   断言不存在 btn.gone            / assert-missing btn.gone
 */

// 命令别名 → 规范名
const ALIASES = {
  '探活': 'ping', 'ping': 'ping',
  '点击': 'tap', 'tap': 'tap', 'click': 'tap',
  '双击': 'dtap', 'dtap': 'dtap', 'double': 'dtap',
  '长按': 'press', 'press': 'press', 'long': 'press', 'longpress': 'press',
  '输入': 'type', 'type': 'type', 'input': 'type', 'settext': 'type',
  '追加输入': 'append', 'append': 'append', 'typeappend': 'append',
  '清空': 'clear', 'clear': 'clear',
  '滑动': 'swipe', 'swipe': 'swipe',
  '上滑': 'swipeup', '下滑': 'swipedown', '左滑': 'swipeleft', '右滑': 'swiperight',
  '等待出现': 'waitappear', 'wait-appear': 'waitappear',
  '等待消失': 'waitdisappear', 'wait-disappear': 'waitdisappear',
  '等待显示': 'waitvisible', '等待可见': 'waitvisible', 'wait-visible': 'waitvisible',
  '等待隐藏': 'waithidden', '等待不可见': 'waithidden', 'wait-hidden': 'waithidden',
  '等待可用': 'waitenabled', 'wait-enabled': 'waitenabled',
  '等待不可用': 'waitdisabled', 'wait-disabled': 'waitdisabled',
  '等待选中': 'waitselected', 'wait-selected': 'waitselected',
  '等待取消选中': 'waitunselected', 'wait-unselected': 'waitunselected',
  '等待聚焦': 'waitfocused', 'wait-focused': 'waitfocused',
  '等待失焦': 'waitunfocused', 'wait-unfocused': 'waitunfocused',
  '等待文本': 'waittext', 'wait-text': 'waittext',
  '等待属性': 'waitattr', 'wait-attr': 'waitattr', 'wait-attribute': 'waitattr',
  '滚动到': 'scrollto',
  '滚动到顶': 'scrolltop', '回到顶部': 'scrolltop', 'scrolltop': 'scrolltop', 'scroll-to-top': 'scrolltop',
  '滚动到底': 'scrollbottom', '到底部': 'scrollbottom', 'scrollbottom': 'scrollbottom', 'scroll-to-bottom': 'scrollbottom',
  '提取变量': 'extractvar', 'extract-var': 'extractvar', 'extract-variable': 'extractvar',
  '设置变量': 'setvar', 'set-var': 'setvar', 'set-variable': 'setvar',
  '保存变量': 'savevar', 'save-var': 'savevar', 'save-variable': 'savevar',
  '计算变量': 'calcvar', 'calc-var': 'calcvar', 'calc': 'calcvar',
  '无障碍检查': 'accessaudit', 'accessibility-audit': 'accessaudit', 'accessibilityaudit': 'accessaudit',
  '断言值': 'avalue', 'assert-value': 'avalue',
  '断言外观': 'alook', 'assert-look': 'alook', 'assert-appearance': 'alook',
  '捏合': 'pinch', 'pinch': 'pinch',
  '等待': 'wait', 'wait': 'wait', 'sleep': 'wait',
  '收起键盘': 'keyboard', '收键盘': 'keyboard', 'dismiss': 'keyboard', 'keyboard': 'keyboard',
  '按键': 'key', 'key': 'key', 'keypress': 'key',
  '截图': 'shot', 'shot': 'shot', 'screenshot': 'shot',
  '断言文本': 'atext', 'assert-text': 'atext', 'asserttext': 'atext',
  '断言数量': 'acount', 'assert-count': 'acount', 'assert-count-equals': 'acount',
  '断言存在': 'aexists', 'assert-exists': 'aexists', 'assertexists': 'aexists',
  '断言不存在': 'amissing', 'assert-missing': 'amissing', 'assertmissing': 'amissing',
  '查找': 'find', 'find': 'find', '查找元素': 'find',
  '断言属性': 'aattr', 'assert-attr': 'aattr', 'assert-attribute': 'aattr', '断言特性': 'aattr',
  '断言显示': 'adisplayed', 'assert-displayed': 'adisplayed', '断言可见': 'adisplayed',
  '断言隐藏': 'ahidden', 'assert-hidden': 'ahidden', '断言不可见': 'ahidden',
  '断言可用': 'aenabled', 'assert-enabled': 'aenabled',
  '断言不可用': 'adisabled', 'assert-disabled': 'adisabled',
  '断言选中': 'aselected', 'assert-selected': 'aselected',
  '断言未选中': 'aunselected', 'assert-unselected': 'aunselected',
  '断言聚焦': 'afocused', 'assert-focused': 'afocused',
  '断言失焦': 'aunfocused', 'assert-unfocused': 'aunfocused',
  '页面源码': 'source', 'source': 'source', 'pagesource': 'source', 'page-source': 'source',
  '元素截图': 'eshot', 'element-shot': 'eshot', 'element-screenshot': 'eshot', '元素截屏': 'eshot',
  '剪贴板': 'clipboard', 'clipboard': 'clipboard',
  '旋转': 'orientation', 'orientation': 'orientation', '旋转屏幕': 'orientation',
  '键盘状态': 'keyboardstate', 'keyboard-state': 'keyboardstate', 'iskeyboardshown': 'keyboardstate',
  '打开链接': 'openurl', 'open-url': 'openurl', 'openurl': 'openurl',
  '弹窗': 'alert', 'alert': 'alert',
  '摇一摇': 'shake', 'shake': 'shake',
  '应用状态': 'appstate', 'app-state': 'appstate', 'appstate': 'appstate',
  '性能开始': 'perfstart', 'perf-start': 'perfstart',
  '性能标记': 'perfmark', 'perf-mark': 'perfmark',
  '性能结束': 'perfstop', 'perf-stop': 'perfstop',
};

// 定位表达式前缀 → Appium 定位策略
const LOCATOR_PREFIXES = {
  'id': 'accessibility id',
  'aid': 'accessibility id',
  'accessibility': 'accessibility id',
  'accessibility-id': 'accessibility id',
  'identifier': 'accessibility id',
  'name': 'name',
  'label': 'label',
  'text': 'text',
  'class': 'class name',
  'type': 'class name',
  'xpath': 'xpath',
  'predicate': '-ios predicate string',
  'ios-predicate': '-ios predicate string',
  'chain': '-ios class chain',
  'classchain': '-ios class chain',
  'class-chain': '-ios class chain',
};

/** 解析 `xpath=//...` / `label=登录` 形式的定位表达式；不是表达式返回 null */
export function parseLocatorExpression(token) {
  if (!token || typeof token !== 'string') return null;
  const eq = token.indexOf('=');
  if (eq <= 0) return null;
  const prefix = token.slice(0, eq).trim().toLowerCase();
  const value = token.slice(eq + 1);
  const using = LOCATOR_PREFIXES[prefix];
  if (!using || !value) return null;
  return { using, value };
}

/** 裸标识默认按 accessibility id 处理；以表达式前缀开头则按对应策略 */
export function locatorFromToken(token) {
  return parseLocatorExpression(token) || { using: 'accessibility id', value: String(token ?? '') };
}

/** 参数对象 → DSL 中的定位表达式（录制步骤/报告用） */
export function locatorToText(params = {}) {
  const using = params.using || 'accessibility id';
  const value = params.value ?? '';
  if (using === 'accessibility id' || using === 'id') return String(value);
  const prefix = {
    'name': 'name',
    'label': 'label',
    'text': 'text',
    'class name': 'class',
    'xpath': 'xpath',
    '-ios predicate string': 'predicate',
    '-ios class chain': 'chain',
  }[using];
  return prefix ? `${prefix}=${value}` : String(value);
}

const isNumber = (s) => s !== '' && Number.isFinite(+s);

/**
 * 解析脚本文本为步骤数组。每个步骤：
 *   { type:'action', action, params, line }        → 下发给 App
 *   { type:'assert', kind, identifier, value, line } → 本地断言
 * 支持块语法：`循环 N` … `结束循环`（N≤100、嵌套≤16、展开后≤10000 步）
 * 解析失败时 throw Error（含行号）。
 */
/** DSL 变量替换：${ts}/${date}/${uuid}/${rand-N}/${env.XXX} */
export function expandVariables(text) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const vars = {
    ts: String(Math.floor(now.getTime() / 1000)),
    date: `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    uuid: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    }),
  };
  return text
    .replace(/\$\{rand-(\d+)\}/g, (_, n) => {
      const length = Math.min(Number(n), 256);
      let s = '';
      for (let i = 0; i < length; i++) s += Math.floor(Math.random() * 10);
      return s;
    })
    .replace(/\$\{ts\}/g, vars.ts)
    .replace(/\$\{date\}/g, vars.date)
    .replace(/\$\{uuid\}/g, vars.uuid)
    .replace(/\$\{env\.([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, k) => process.env[k] ?? '');
}

/**
 * 计算算术表达式（+ - * / % 与括号，支持一元正负），不使用 eval。
 * options.checkOnly 仅校验语法，不因除零报错（供解析期校验变量占位符使用）。
 */
export function evalArithmetic(input, options = {}) {
  const checkOnly = !!options.checkOnly;
  const text = String(input ?? '');
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < text.length && /[0-9.]/.test(text[i])) num += text[i++];
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(num)) throw new Error(`无效数字 "${num}"`);
      tokens.push(num);
      continue;
    }
    if ('+-*/%()'.includes(ch)) { tokens.push(ch); i++; continue; }
    throw new Error(`不支持的字符 "${ch}"`);
  }
  let pos = 0;
  const peek = () => tokens[pos];
  const parseExpression = () => {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[pos++];
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  };
  const parseTerm = () => {
    let value = parseFactor();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = tokens[pos++];
      const right = parseFactor();
      if ((op === '/' || op === '%') && right === 0 && !checkOnly) throw new Error('除数为 0');
      value = op === '*' ? value * right : op === '/' ? value / right : value % right;
    }
    return value;
  };
  const parseFactor = () => {
    const token = peek();
    if (token === undefined) throw new Error('表达式不完整');
    if (token === '(') {
      pos++;
      const value = parseExpression();
      if (peek() !== ')') throw new Error('缺少右括号');
      pos++;
      return value;
    }
    if (token === '-') { pos++; return -parseFactor(); }
    if (token === '+') { pos++; return parseFactor(); }
    const value = Number(token);
    if (Number.isNaN(value)) throw new Error(`意外的符号 "${token}"`);
    pos++;
    return value;
  };
  const value = parseExpression();
  if (pos !== tokens.length) throw new Error(`多余的内容 "${tokens[pos]}"`);
  if (!checkOnly && !Number.isFinite(value)) throw new Error('结果不是有限数值');
  return checkOnly ? value : Number(value.toPrecision(12));
}

function isQuoteDelimiter(text, index) {
  return text[index] === '"' || index === 0 || !/[\p{L}\p{N}_]/u.test(text[index - 1]);
}

function stripComment(text) {
  let quote = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length && ['"', "'", '\\'].includes(text[i + 1])) {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = 0;
    } else if ((ch === '"' || ch === "'") && isQuoteDelimiter(text, i)) {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i);
    }
  }
  return text;
}

/** 按空白切分参数，支持引号与反斜杠转义 */
function splitArgs(text, lineNo) {
  const args = [];
  let current = '';
  let quote = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length && ['"', "'", '\\'].includes(text[i + 1])) {
      current += text[++i];
      continue;
    }
    if (quote) {
      if (ch === quote) quote = 0;
      else current += ch;
    } else if ((ch === '"' || ch === "'") && isQuoteDelimiter(text, i)) {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) { args.push(current); current = ''; }
    } else {
      current += ch;
    }
  }
  if (quote) throw new Error(`第 ${lineNo} 行: 引号未闭合`);
  if (current) args.push(current);
  return args;
}

function tailAfterArgs(text, count) {
  let index = 0;
  for (let token = 0; token < count; token++) {
    while (index < text.length && /\s/.test(text[index])) index++;
    let quote = 0;
    for (; index < text.length; index++) {
      const ch = text[index];
      if (ch === '\\' && index + 1 < text.length && ['"', "'", '\\'].includes(text[index + 1])) {
        index++;
        continue;
      }
      if (quote) {
        if (ch === quote) quote = 0;
      } else if ((ch === '"' || ch === "'") && isQuoteDelimiter(text, index)) {
        quote = ch;
      } else if (/\s/.test(ch)) {
        break;
      }
    }
  }
  return text.slice(index).trim();
}

function unquoteArg(text) {
  const trimmed = text.trim();
  if (trimmed.length >= 2 && ((trimmed[0] === '"' && trimmed.at(-1) === '"') ||
      (trimmed[0] === "'" && trimmed.at(-1) === "'"))) {
    return trimmed.slice(1, -1).replace(/\\(["'\\])/g, '$1');
  }
  return trimmed;
}

export function parseScript(text, options = {}) {
  const { expand = true, allowRetry = true } = options;
  if (expand) text = expandVariables(text);
  const steps = [];
  // 循环与条件块共用块栈，emit 总是写入最内层块的 body
  // 循环帧: { kind:'loop', count, line, body }
  // 条件帧: { kind:'if', line, condition, then, else, inElse, body }
  const blockStack = [];
  const lines = text.split('\n');
  const MAX_LOOP = 100;
  const MAX_BLOCK_DEPTH = 16;
  const MAX_EXPANDED_STEPS = 10000;

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = stripComment(raw).trim();
    if (!line) return;
    const sp = line.indexOf(' ');
    const cmdWord = (sp === -1 ? line : line.slice(0, sp)).toLowerCase();
    const rest = sp === -1 ? '' : line.slice(sp + 1).trim();
    const args = rest ? splitArgs(rest, lineNo) : [];
    // 步骤路由：进入最内层块（循环/条件）的 body，否则进入顶层步骤
    const emit = (s) => {
      const target = blockStack.length ? blockStack[blockStack.length - 1].body : steps;
      if (target.length >= MAX_EXPANDED_STEPS) {
        throw new Error(`第 ${lineNo} 行: 脚本超过 ${MAX_EXPANDED_STEPS} 步上限`);
      }
      target.push(s);
    };

    if (cmdWord === '可选' || cmdWord === 'optional') {
      if (!rest) throw new Error(`第 ${lineNo} 行: 可选 后需要一条动作或断言`);
      const innerSteps = parseScript(rest, { expand: false });
      if (innerSteps.length !== 1) {
        throw new Error(`第 ${lineNo} 行: 可选仅支持展开为一步的命令`);
      }
      const step = innerSteps[0];
      step.line = lineNo;
      step.optional = true;
      emit(step);
      return;
    }

    if (cmdWord === '重试' || cmdWord === 'retry') {
      if (!allowRetry) throw new Error(`第 ${lineNo} 行: 重试命令不能嵌套`);
      const maxAttempts = Number(args[0]);
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
        throw new Error(`第 ${lineNo} 行: 重试次数须为 1~5 的整数（含首次执行）`);
      }
      const hasInterval = isNumber(args[1]);
      const interval = hasInterval ? +args[1] : 0.5;
      if (interval < 0 || interval > 10) {
        throw new Error(`第 ${lineNo} 行: 重试间隔须为 0~10 秒`);
      }
      const inner = tailAfterArgs(rest, hasInterval ? 2 : 1);
      if (!inner) throw new Error(`第 ${lineNo} 行: 重试 后需要一条动作或断言`);
      const innerSteps = parseScript(inner, { expand: false, allowRetry: false });
      if (innerSteps.length !== 1) {
        throw new Error(`第 ${lineNo} 行: 重试仅支持展开为一步的命令（输入命令请先单独清空）`);
      }
      const step = innerSteps[0];
      step.line = lineNo;
      step.retry = { maxAttempts, interval };
      emit(step);
      return;
    }

    // ---- 块语法（在别名表之前处理）----
    if (cmdWord === '循环' || cmdWord === 'loop' || cmdWord === 'repeat') {
      const count = Number(args[0]);
      if (!Number.isInteger(count) || count < 1) {
        throw new Error(`第 ${lineNo} 行: 循环 需要正整数次数（如: 循环 3）`);
      }
      if (count > MAX_LOOP) {
        throw new Error(`第 ${lineNo} 行: 循环次数 ${count} 超过上限 ${MAX_LOOP}（防误写死循环）`);
      }
      if (blockStack.length >= MAX_BLOCK_DEPTH) {
        throw new Error(`第 ${lineNo} 行: 块（循环/如果）嵌套超过上限 ${MAX_BLOCK_DEPTH} 层`);
      }
      blockStack.push({ kind: 'loop', count, line: lineNo, body: [] });
      return;
    }
    if (cmdWord === '结束循环' || cmdWord === 'endloop' || cmdWord === 'end-loop') {
      const frame = blockStack[blockStack.length - 1];
      if (!frame) {
        throw new Error(`第 ${lineNo} 行: 结束循环 没有匹配的 循环 开始`);
      }
      if (frame.kind !== 'loop') {
        throw new Error(`第 ${lineNo} 行: 结束循环 与第 ${frame.line} 行的 如果 不匹配（请先写 结束如果）`);
      }
      blockStack.pop();
      const target = blockStack.length ? blockStack[blockStack.length - 1].body : steps;
      const expandedCount = frame.body.length * frame.count;
      if (expandedCount > MAX_EXPANDED_STEPS || target.length + expandedCount > MAX_EXPANDED_STEPS) {
        throw new Error(`第 ${lineNo} 行: 循环展开后超过 ${MAX_EXPANDED_STEPS} 步上限`);
      }
      for (let n = 0; n < frame.count; n++) {
        for (const s of frame.body) target.push(s);
      }
      return;
    }
    // ---- 条件块：如果 <单条断言> … [否则如果 …] [否则 …] 结束如果（运行时求值，不展开）----
    if (cmdWord === '如果' || cmdWord === 'if') {
      if (!rest) {
        throw new Error(`第 ${lineNo} 行: 如果 后需要一条断言（如: 如果 断言存在 btn.next）`);
      }
      if (blockStack.length >= MAX_BLOCK_DEPTH) {
        throw new Error(`第 ${lineNo} 行: 块（循环/如果）嵌套超过上限 ${MAX_BLOCK_DEPTH} 层`);
      }
      const frame = { kind: 'if', line: lineNo, branches: [], else: [], inElse: false, body: null };
      addBranch(frame, conditionOf(rest, lineNo, '如果'));
      blockStack.push(frame);
      return;
    }
    if (cmdWord === '否则如果' || cmdWord === 'elseif' || cmdWord === 'else-if') {
      const frame = blockStack[blockStack.length - 1];
      if (!frame || frame.kind !== 'if') {
        throw new Error(`第 ${lineNo} 行: 否则如果 没有匹配的 如果`);
      }
      if (frame.inElse) {
        throw new Error(`第 ${lineNo} 行: 否则如果 不能出现在 否则 之后（第 ${frame.line} 行的 如果）`);
      }
      addBranch(frame, conditionOf(rest, lineNo, '否则如果'));
      return;
    }
    if (cmdWord === '否则' || cmdWord === 'else') {
      const frame = blockStack[blockStack.length - 1];
      if (!frame || frame.kind !== 'if') {
        throw new Error(`第 ${lineNo} 行: 否则 没有匹配的 如果`);
      }
      if (frame.inElse) {
        throw new Error(`第 ${lineNo} 行: 否则 重复（第 ${frame.line} 行的 如果 已包含 否则）`);
      }
      if (rest) {
        // 兼容 `否则 如果 <断言>` 写法
        const chained = rest.match(/^(?:如果|if)\s+([\s\S]+)$/i);
        if (!chained) throw new Error(`第 ${lineNo} 行: 否则 后不能带内容（多分支请写 否则如果 <断言>）`);
        addBranch(frame, conditionOf(chained[1], lineNo, '否则如果'));
        return;
      }
      frame.inElse = true;
      frame.body = frame.else;
      return;
    }
    if (cmdWord === '结束如果' || cmdWord === 'endif' || cmdWord === 'end-if') {
      const frame = blockStack[blockStack.length - 1];
      if (!frame) {
        throw new Error(`第 ${lineNo} 行: 结束如果 没有匹配的 如果 开始`);
      }
      if (frame.kind !== 'if') {
        throw new Error(`第 ${lineNo} 行: 结束如果 与第 ${frame.line} 行的 循环 不匹配（请先写 结束循环）`);
      }
      blockStack.pop();
      const target = blockStack.length ? blockStack[blockStack.length - 1].body : steps;
      if (target.length >= MAX_EXPANDED_STEPS) {
        throw new Error(`第 ${lineNo} 行: 脚本超过 ${MAX_EXPANDED_STEPS} 步上限`);
      }
      target.push({ type: 'if', branches: frame.branches, else: frame.else, line: frame.line });
      return;
    }

    const canonical = ALIASES[cmdWord];
    if (!canonical) throw new Error(`第 ${lineNo} 行: 未知命令 "${cmdWord}"`);

    switch (canonical) {
      case 'ping':
        emit(action('ping', {}, lineNo));
        break;
      case 'tap':
        if (!args.length) throw new Error(`第 ${lineNo} 行: 点击 需要 identifier 或 x y`);
        if (isNumber(args[0])) {
          if (!isNumber(args[1])) throw new Error(`第 ${lineNo} 行: 点击 坐标需要两个数字`);
          emit(action('tap', { x: +args[0], y: +args[1] }, lineNo));
        } else {
          const loc = parseLocatorExpression(args[0]);
          if (loc) {
            emit(action('element_action', { ...loc, action: 'click' }, lineNo));
          } else {
            emit(action('tap_view', { identifier: args[0] }, lineNo));
          }
        }
        break;
      case 'dtap':
        if (isNumber(args[0])) {
          if (!isNumber(args[1])) throw new Error(`第 ${lineNo} 行: 双击 坐标需要两个数字`);
          emit(action('double_tap', { x: +args[0], y: +args[1] }, lineNo));
        } else {
          if (!args[0]) throw new Error(`第 ${lineNo} 行: 双击 需要 identifier 或 x y`);
          const loc = parseLocatorExpression(args[0]);
          if (loc) {
            emit(action('element_action', { ...loc, action: 'double_click' }, lineNo));
          } else {
            emit(action('double_tap', { identifier: args[0] }, lineNo));
          }
        }
        break;
      case 'press': {
        if (isNumber(args[0])) {
          if (!isNumber(args[1])) throw new Error(`第 ${lineNo} 行: 长按 坐标需要两个数字`);
          const dur = isNumber(args[2]) ? +args[2] : 0.8;
          emit(action('long_press', { x: +args[0], y: +args[1], duration: dur }, lineNo));
        } else {
          const dur = isNumber(args[1]) ? +args[1] : 0.8;
          const loc = parseLocatorExpression(args[0]);
          if (loc) {
            emit(action('element_action', { ...loc, action: 'long_click', duration: dur }, lineNo));
          } else {
            emit(action('long_press', { identifier: args[0], duration: dur }, lineNo));
          }
        }
        break;
      }
      case 'type': case 'append': {
        if (!rest) throw new Error(`第 ${lineNo} 行: 输入 需要 identifier 文本`);
        const parsed = parseLocatorAndText(rest, args);
        const identifier = parsed.token;
        const text = parsed.text;
        if (!identifier || !text) throw new Error(`第 ${lineNo} 行: 输入 需要 identifier 文本`);
        const loc = parseLocatorExpression(identifier);
        const appendOnly = canonical === 'append';
        if (loc) {
          if (!appendOnly) emit(action('element_action', { ...loc, action: 'clear' }, lineNo));
          emit(action('element_action', { ...loc, action: 'send_keys', text }, lineNo));
        } else {
          if (!appendOnly) emit(action('clear_text', { identifier }, lineNo));
          emit(action('type_text', { identifier, text }, lineNo));
        }
        break;
      }
      case 'clear': {
        if (!args.length) throw new Error(`第 ${lineNo} 行: 清空 需要 identifier`);
        const loc = parseLocatorExpression(args[0]);
        if (loc) emit(action('element_action', { ...loc, action: 'clear' }, lineNo));
        else emit(action('clear_text', { identifier: args[0] }, lineNo));
        break;
      }
      case 'swipe': {
        // 按位置校验（filter 方案会把非数字 token 静默挤掉导致坐标错位配对）
        if (![0, 1, 2, 3].every((i) => isNumber(args[i]))) {
          throw new Error(`第 ${lineNo} 行: 滑动 需要 fromX fromY toX toY 四个数字`);
        }
        const params = { fromX: +args[0], fromY: +args[1], toX: +args[2], toY: +args[3] };
        if (isNumber(args[4])) params.duration = +args[4];
        emit(action('swipe', params, lineNo));
        break;
      }
      case 'swipeup': case 'swipedown': case 'swipeleft': case 'swiperight': {
        // 方向滑动：可选 [距离pt] [起点元素标识] [秒]
        // 上滑=手指向上（内容向上滚动看下方内容）
        const dirMap = { swipeup: 'up', swipedown: 'down', swipeleft: 'left', swiperight: 'right' };
        const params = { direction: dirMap[canonical] };
        if (isNumber(args[0])) params.distance = +args[0];
        const originId = args.find(a => !isNumber(a));
        if (originId) params.originIdentifier = originId;
        if (args.length >= 2 && isNumber(args[args.length - 1]) && args.length > 1) {
          const maybeDur = +args[args.length - 1];
          if (maybeDur <= 3 && args.indexOf(args[args.length - 1]) > (isNumber(args[0]) ? 1 : 0)) {
            params.duration = maybeDur;   // 末尾 ≤3 的小数视为时长
          }
        }
        emit(action('swipe', params, lineNo));
        break;
      }
      case 'waitappear': case 'waitdisappear': case 'waitvisible': case 'waithidden':
      case 'waitenabled': case 'waitdisabled': case 'waitselected': case 'waitunselected':
      case 'waitfocused': case 'waitunfocused': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: ${cmdWord} 需要 identifier [超时秒]`);
        const state = canonical.slice(4);
        const params = { state, timeout: 10 };
        if (isNumber(args[1])) params.timeout = Math.min(+args[1], 60);
        const loc = parseLocatorExpression(args[0]);
        if (loc) {
          emit(action('wait_for_element', { ...loc, ...params }, lineNo));
        } else {
          emit(action('wait_for', { identifier: args[0], ...params }, lineNo));
        }
        break;
      }
      case 'waittext': case 'waitattr': {
        const textMode = canonical === 'waittext';
        const operatorIndex = textMode ? 1 : 2;
        const opWord = args[operatorIndex];
        const matchOperator = { '包含': 'contains', 'contains': 'contains', '等于': 'equals', 'equals': 'equals', 'equal': 'equals' }[opWord];
        if (!args[0] || (!textMode && !args[1]) || !matchOperator) {
          throw new Error(`第 ${lineNo} 行: ${cmdWord} 参数格式应为 ${textMode ? '<定位> 包含|等于 <文本>' : '<定位> <属性> 包含|等于 <值>'} [超时秒]`);
        }
        let expected = tailAfterArgs(rest, operatorIndex + 1);
        let timeout = 10;
        const trailingTimeout = expected.match(/^(.*\S)\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
        if (trailingTimeout && Number.isFinite(+trailingTimeout[2])) {
          expected = trailingTimeout[1].trim();
          timeout = Math.min(Math.max(+trailingTimeout[2], 0.5), 60);
        }
        expected = unquoteArg(expected);
        if (!expected && matchOperator === 'contains') {
          throw new Error(`第 ${lineNo} 行: ${cmdWord} 的包含内容不能为空`);
        }
        if (!expected && !/["']\s*$/.test(rest)) {
          throw new Error(`第 ${lineNo} 行: ${cmdWord} 需要等待的${textMode ? '文本' : '属性值'}`);
        }
        const loc = locatorFromToken(args[0]);
        emit(action('wait_for_attribute', {
          ...loc, attribute: textMode ? 'text' : args[1], operator: matchOperator, expected, timeout,
        }, lineNo));
        break;
      }
      case 'scrollto': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 滚动到 需要 identifier`);
        const loc = parseLocatorExpression(args[0]);
        if (loc) emit(action('element_action', { ...loc, action: 'scroll_to' }, lineNo));
        else emit(action('scroll_to', { identifier: args[0] }, lineNo));
        break;
      }
      case 'scrolltop': case 'scrollbottom': {
        const loc = args[0] ? locatorFromToken(args[0]) : { using: 'class name', value: 'UIScrollView', index: 0 };
        const actionName = canonical === 'scrolltop' ? 'scroll_to_top' : 'scroll_to_bottom';
        emit(action('element_action', { ...loc, action: actionName }, lineNo));
        break;
      }
      case 'accessaudit':
        emit(action('accessibility_audit', {
          maxIssues: isNumber(args[0]) ? Math.min(Math.max(+args[0], 1), 500) : 200,
        }, lineNo));
        break;
      case 'extractvar': {
        const pattern = unquoteArg(tailAfterArgs(rest, 3));
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(args[0] || '') || !args[1] || !args[2] || !pattern) {
          throw new Error(`第 ${lineNo} 行: 提取变量 需要 <名称> <定位> <属性> <正则>`);
        }
        try { new RegExp(pattern, 'u'); }
        catch (error) { throw new Error(`第 ${lineNo} 行: 正则无效: ${error.message}`); }
        emit({ type: 'extract_variable', name: args[0], locator: locatorFromToken(args[1]),
               attribute: args[2], pattern, line: lineNo });
        break;
      }
      case 'setvar': {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(args[0] || '')) {
          throw new Error(`第 ${lineNo} 行: 设置变量 需要 <名称> <值>`);
        }
        const value = unquoteArg(tailAfterArgs(rest, 1));
        if (!value && !/["']\s*$/.test(rest)) {
          throw new Error(`第 ${lineNo} 行: 设置变量 需要 <名称> <值>`);
        }
        emit({ type: 'set_variable', name: args[0], value, line: lineNo });
        break;
      }
      case 'calcvar': {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(args[0] || '')) {
          throw new Error(`第 ${lineNo} 行: 计算变量 需要 <名称> <表达式>`);
        }
        const expression = unquoteArg(tailAfterArgs(rest, 1));
        if (!expression) throw new Error(`第 ${lineNo} 行: 计算变量 需要 <名称> <表达式>`);
        try { evalArithmetic(expression.replace(/\$\{[A-Za-z_][A-Za-z0-9_]*\}/g, '0'), { checkOnly: true }); }
        catch (error) { throw new Error(`第 ${lineNo} 行: 计算变量 表达式无效: ${error.message}`); }
        emit({ type: 'calc_variable', name: args[0], expression, line: lineNo });
        break;
      }
      case 'savevar': {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(args[0] || '') || !args[1]) {
          throw new Error(`第 ${lineNo} 行: 保存变量 需要 <名称> <定位> [属性]`);
        }
        emit({ type: 'variable', name: args[0], locator: locatorFromToken(args[1]),
               attribute: args[2] || 'text', line: lineNo });
        break;
      }
      case 'avalue': {
        if (args.length < 3) throw new Error(`第 ${lineNo} 行: 断言值 需要 identifier [包含|等于] 值`);
        const opWord = args[1];
        const isContains = opWord === '包含' || opWord === 'contains';
        const isEquals = opWord === '等于' || opWord === 'equals';
        if (!isContains && !isEquals) {
          throw new Error(`第 ${lineNo} 行: 断言值 第二个参数须为 包含/等于（实际 "${opWord}"）`);
        }
        const kind = isContains ? 'value_contains' : 'value_equals';
        const at = rest.indexOf(opWord);
        const value = at >= 0 ? rest.slice(at + opWord.length).trim() : args.slice(2).join(' ');
        const loc = parseLocatorExpression(args[0]);
        if (loc) emit({ type: 'assert', kind, locator: loc, value, line: lineNo });
        else emit(assert(kind, args[0], value, lineNo));
        break;
      }
      case 'alook': {
        // 断言外观 <名称> [阈值%]：视觉回归（基线不存在时自动建立）
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 断言外观 需要 基线名称 [阈值%]`);
        emit({ type: 'look', name: args[0],
               threshold: isNumber(args[1]) ? Math.min(Math.max(+args[1], 0), 100) : 1.0,
               pixelTolerance: isNumber(args[2]) ? Math.min(Math.max(+args[2], 0), 255) : 24,
               line: lineNo });
        break;
      }
      case 'pinch': {
        if (![0, 1, 2, 3].every((i) => isNumber(args[i]))) {
          throw new Error(`第 ${lineNo} 行: 捏合 需要 centerX centerY radiusFrom radiusTo 四个数字`);
        }
        emit(action('pinch', { x: +args[0], y: +args[1], radiusFrom: +args[2], radiusTo: +args[3] }, lineNo));
        break;
      }
      case 'wait': {
        const sec = +args[0] || 1;
        emit(action('wait', { seconds: Math.min(sec, 60) }, lineNo));
        break;
      }
      case 'perfstart':
        emit(action('perf_start', { interval: isNumber(args[0]) ? Math.min(Math.max(+args[0], 0.1), 5) : 0.5 }, lineNo));
        break;
      case 'perfmark': {
        const label = unquoteArg(rest);
        if (!label) throw new Error(`第 ${lineNo} 行: 性能标记 需要非空名称`);
        emit(action('perf_mark', { label }, lineNo));
        break;
      }
      case 'perfstop':
        emit(action('perf_stop', {}, lineNo));
        break;
      case 'keyboard':
        emit(action('dismiss_keyboard', {}, lineNo));
        break;
      case 'key': {
        // 按键 回车/删除/A/任意字符（不依赖系统键盘 UI 是否显示）
        const alias = { '回车': 'return', 'enter': 'return', 'return': 'return',
                        '删除': 'delete', '退格': 'delete', 'delete': 'delete', 'backspace': 'delete' };
        const k = args[0];
        if (!k) throw new Error(`第 ${lineNo} 行: 按键 需要 回车/删除/任意字符`);
        emit(action('press_key', { key: alias[k.toLowerCase()] || k, identifier: args[1] || undefined }, lineNo));
        break;
      }
      case 'shot': {
        const params = { quality: 1 };
        emit({ type: 'shot', file: args[0] || 'shot.png', params, line: lineNo });
        break;
      }
      case 'atext': {
        if (args.length < 3) throw new Error(`第 ${lineNo} 行: 断言文本 需要 identifier [包含|等于] 文本`);
        const identifier = args[0];
        const opWord = args[1];
        const isContains = opWord === '包含' || opWord === 'contains';
        const isEquals = opWord === '等于' || opWord === 'equals';
        if (!isContains && !isEquals) {
          throw new Error(`第 ${lineNo} 行: 断言文本 第二个参数须为 包含/等于（实际 "${opWord}"）`);
        }
        const kind = isContains ? 'text_contains' : 'text_equals';
        // 安全提取：indexOf 未命中时回退为 args[2] 起重组，避免负索引错位截断
        const at = rest.indexOf(opWord);
        const value = at >= 0 ? rest.slice(at + opWord.length).trim() : args.slice(2).join(' ');
        const loc = parseLocatorExpression(identifier);
        if (loc) emit({ type: 'assert', kind, locator: loc, value, line: lineNo });
        else emit(assert(kind, identifier, value, lineNo));
        break;
      }
      case 'acount': {
        const expected = Number(args[2]);
        const kind = { '等于': 'count_equals', 'equals': 'count_equals',
          '至少': 'count_at_least', 'atleast': 'count_at_least',
          '至多': 'count_at_most', 'atmost': 'count_at_most' }[args[1]];
        if (!args[0] || !kind || !Number.isInteger(expected) || expected < 0) {
          throw new Error(`第 ${lineNo} 行: 断言数量 需要 <定位> 等于|至少|至多 <非负整数>`);
        }
        emit({ type: 'assert', kind, locator: locatorFromToken(args[0]), value: expected, line: lineNo });
        break;
      }
      case 'aexists': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 断言存在 需要 identifier`);
        const loc = parseLocatorExpression(args[0]);
        if (loc) emit({ type: 'assert', kind: 'exists', locator: loc, value: null, line: lineNo });
        else emit(assert('exists', args[0], null, lineNo));
        break;
      }
      case 'amissing': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 断言不存在 需要 identifier`);
        const loc = parseLocatorExpression(args[0]);
        if (loc) emit({ type: 'assert', kind: 'missing', locator: loc, value: null, line: lineNo });
        else emit(assert('missing', args[0], null, lineNo));
        break;
      }
      case 'find': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 查找 需要 identifier 或定位表达式`);
        const loc = locatorFromToken(args[0]);
        emit(action('find_element', { ...loc }, lineNo));
        break;
      }
      case 'aattr': {
        if (args.length < 4) throw new Error(`第 ${lineNo} 行: 断言属性 需要 <定位> <属性> 包含|等于 <值>`);
        const loc = locatorFromToken(args[0]);
        const attribute = args[1];
        const opWord = args[2];
        const isContains = opWord === '包含' || opWord === 'contains';
        const isEquals = opWord === '等于' || opWord === 'equals';
        if (!isContains && !isEquals) {
          throw new Error(`第 ${lineNo} 行: 断言属性 第三个参数须为 包含/等于（实际 "${opWord}"）`);
        }
        const at = rest.indexOf(opWord);
        const value = at >= 0 ? rest.slice(at + opWord.length).trim() : args.slice(3).join(' ');
        emit({ type: 'assert', kind: isContains ? 'attribute_contains' : 'attribute_equals',
               locator: loc, attribute, value, line: lineNo });
        break;
      }
      case 'adisplayed': case 'ahidden': case 'aenabled': case 'adisabled': case 'aselected':
      case 'aunselected': case 'afocused': case 'aunfocused': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: ${cmdWord} 需要 identifier 或定位表达式`);
        const loc = locatorFromToken(args[0]);
        const kindMap = { adisplayed: 'displayed', ahidden: 'hidden',
                          aenabled: 'enabled', adisabled: 'disabled', aselected: 'selected',
                          aunselected: 'unselected', afocused: 'focused', aunfocused: 'unfocused' };
        emit({ type: 'assert', kind: kindMap[canonical], locator: loc, value: null, line: lineNo });
        break;
      }
      case 'source': {
        emit({ type: 'source', file: args[0] || null, line: lineNo });
        break;
      }
      case 'eshot': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 元素截图 需要 identifier 或定位表达式`);
        emit({ type: 'element_shot', locator: locatorFromToken(args[0]),
               file: args[1] || 'element.png', line: lineNo });
        break;
      }
      case 'clipboard': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === '设置' || sub === 'set') {
          const text = rest.slice(rest.indexOf(args[0]) + args[0].length).trim();
          emit(action('clipboard_set', { text }, lineNo));
        } else if (sub === '获取' || sub === 'get') {
          emit(action('clipboard_get', {}, lineNo));
        } else {
          throw new Error(`第 ${lineNo} 行: 剪贴板 需要 设置 <文本> 或 获取`);
        }
        break;
      }
      case 'orientation': {
        const word = (args[0] || '').toLowerCase();
        const landscape = word === '横屏' || word === 'landscape' || word === '横向';
        const portrait = word === '竖屏' || word === 'portrait' || word === '纵向';
        if (!landscape && !portrait) {
          if (args[0]) throw new Error(`第 ${lineNo} 行: 旋转 仅支持 横屏/竖屏`);
          emit(action('orientation', {}, lineNo));
        } else {
          emit(action('orientation', { orientation: landscape ? 'LANDSCAPE' : 'PORTRAIT' }, lineNo));
        }
        break;
      }
      case 'keyboardstate':
        emit(action('keyboard_state', {}, lineNo));
        break;
      case 'openurl': {
        if (!args[0]) throw new Error(`第 ${lineNo} 行: 打开链接 需要 URL`);
        emit(action('open_url', { url: args[0] }, lineNo));
        break;
      }
      case 'alert': {
        const sub = (args[0] || '文本').toLowerCase();
        const actionName = (sub === '接受' || sub === 'accept') ? 'accept'
          : (sub === '关闭' || sub === 'dismiss') ? 'dismiss'
          : (sub === '设置文本' || sub === 'settext') ? 'set_text' : 'get';
        const params = { action: actionName };
        if (actionName === 'set_text') {
          params.text = rest.slice(rest.indexOf(args[0]) + args[0].length).trim();
        }
        emit(action('alert', params, lineNo));
        break;
      }
      case 'shake':
        emit(action('shake', {}, lineNo));
        break;
      case 'appstate':
        emit(action('app_state', {}, lineNo));
        break;
    }
  });
  if (blockStack.length > 0) {
    const frame = blockStack[blockStack.length - 1];
    throw new Error(frame.kind === 'loop'
      ? `第 ${frame.line} 行: 循环 未闭合（缺少 结束循环）`
      : `第 ${frame.line} 行: 如果 未闭合（缺少 结束如果）`);
  }
  return steps;

  function action(name, params, line) { return { type: 'action', action: name, params, line }; }
  function assert(kind, identifier, value, line) { return { type: 'assert', kind, identifier, value, line }; }
  function conditionOf(text, line, keyword) {
    const innerSteps = parseScript(text, { expand: false, allowRetry: false });
    if (innerSteps.length !== 1 || innerSteps[0].type !== 'assert' || innerSteps[0].optional) {
      throw new Error(`第 ${line} 行: ${keyword} 的条件必须是单条断言命令（不能是 可选/重试/块）`);
    }
    return { ...innerSteps[0], line };
  }
  function addBranch(frame, condition) {
    const branch = { condition, body: [] };
    frame.branches.push(branch);
    frame.body = branch.body;
  }
}

/** 录制步骤（record_stop 返回的 steps）→ DSL 文本 */
export function stepsToDSL(steps) {
  const lines = ['# IUIAuto 录制脚本（可手工编辑）', `# 生成时间: ${new Date().toLocaleString()}`];
  for (const s of steps || []) {
    const id = s.identifier || '';
    const withId = (cmd, extra = '') => id ? `${cmd} ${id}${extra ? ' ' + extra : ''}` : `${cmd} ${extra}`;
    switch (s.action) {
      case 'tap':
        lines.push((s.tapCount || 1) >= 2 ? withId('双击', `${s.x} ${s.y}`) : (id ? `点击 ${id}` : `点击 ${s.x} ${s.y}`));
        break;
      case 'long_press':
        lines.push(id ? `长按 ${id} ${s.duration}` : `长按 ${s.x} ${s.y} ${s.duration}`);
        break;
      case 'swipe':
        lines.push(`滑动 ${s.fromX} ${s.fromY} ${s.toX} ${s.toY}${id ? `   # ${id}` : ''}`);
        break;
      case 'type_text':
        // 输入命令本身会先清空再写入，保证终态与录制时一致
        lines.push(id ? `输入 ${id} ${s.text}` : `# 跳过无标识输入步骤: ${JSON.stringify(s)}`);
        break;
      case 'clear_text':
        lines.push(`清空 ${id}`);
        break;
      case 'element_action': {
        const loc = locatorToText(s);
        switch (s.action) {
          case 'click': lines.push(`点击 ${loc}`); break;
          case 'double_click': lines.push(`双击 ${loc}`); break;
          case 'long_click': lines.push(`长按 ${loc} ${s.duration ?? 1.0}`); break;
          case 'send_keys': lines.push(`输入 ${loc} ${s.text ?? ''}`); break;
          case 'clear': lines.push(`清空 ${loc}`); break;
          case 'scroll_to': lines.push(`滚动到 ${loc}`); break;
          case 'scroll_to_top': lines.push(`滚动到顶${s.using === 'class name' ? '' : ' ' + loc}`); break;
          case 'scroll_to_bottom': lines.push(`滚动到底${s.using === 'class name' ? '' : ' ' + loc}`); break;
          default: lines.push(`# 元素动作 ${s.action}: ${JSON.stringify(s)}`);
        }
        break;
      }
      case 'accessibility_audit':
        lines.push(`无障碍检查 ${s.maxIssues ?? 200}`);
        break;
      case 'extract_variable':
        lines.push(`提取变量 ${s.name} ${locatorToText(s.locator)} ${s.attribute} ${JSON.stringify(s.pattern ?? '')}`);
        break;
      case 'set_variable':
        lines.push(`设置变量 ${s.name} ${s.value ?? ''}`);
        break;
      case 'variable':
        lines.push(`保存变量 ${s.name} ${locatorToText(s.locator)} ${s.attribute ?? 'text'}`);
        break;
      case 'find_element':
        lines.push(`查找 ${locatorToText(s)}`);
        break;
      case 'wait_for_element': {
        const command = {
          appear: '等待出现', disappear: '等待消失', visible: '等待显示', hidden: '等待隐藏',
          enabled: '等待可用', disabled: '等待不可用', selected: '等待选中',
          unselected: '等待取消选中', focused: '等待聚焦', unfocused: '等待失焦',
        }[s.state] || '等待出现';
        lines.push(`${command} ${locatorToText(s)} ${s.timeout ?? 10}`);
        break;
      }
      case 'wait_for_attribute': {
        const textMode = s.attribute === 'text';
        const expected = String(s.expected ?? '');
        const quoted = /\s/.test(expected) || expected === '' ? `"${expected}"` : expected;
        const command = textMode ? `等待文本 ${locatorToText(s)}` : `等待属性 ${locatorToText(s)} ${s.attribute}`;
        lines.push(`${command} ${s.operator === 'contains' ? '包含' : '等于'} ${quoted} ${s.timeout ?? 10}`);
        break;
      }
      case 'perf_start':
        lines.push(`性能开始 ${s.interval ?? 0.5}`);
        break;
      case 'perf_mark':
        lines.push(`性能标记 ${s.label ?? ''}`);
        break;
      case 'perf_stop':
        lines.push('性能结束');
        break;
      case 'clipboard_set':
        lines.push(`剪贴板 设置 ${s.text ?? ''}`);
        break;
      case 'clipboard_get':
        lines.push('剪贴板 获取');
        break;
      case 'open_url':
        lines.push(`打开链接 ${s.url ?? ''}`);
        break;
      case 'orientation':
        lines.push(s.orientation ? `旋转 ${s.orientation}` : '旋转');
        break;
      case 'alert':
        lines.push(`弹窗 ${s.action ?? 'get'}`);
        break;
      default:
        lines.push(`# 未识别步骤: ${JSON.stringify(s)}`);
    }
  }
  return lines.join('\n') + '\n';
}

/** 输入类命令解析：支持 `输入 <定位> 文本`、`输入 <定位> | 文本` 与引号定位 */
function parseLocatorAndText(rest, args) {
  const pipe = rest.indexOf(' | ');
  if (pipe >= 0) {
    return { token: rest.slice(0, pipe).trim(), text: rest.slice(pipe + 3).trim() };
  }
  const quoted = rest.match(/^(["'])([\s\S]*?)\1\s+([\s\S]*)$/);
  if (quoted) {
    return { token: quoted[2].replace(/\\(["'\\])/g, '$1'), text: quoted[3].trim() };
  }
  const token = args[0];
  const at = rest.indexOf(token);
  const text = at >= 0 ? rest.slice(at + token.length).trim() : args.slice(1).join(' ');
  return { token, text: text || args.slice(1).join(' ') };
}

/** 使用说明文本 */
export const DSL_HELP = `支持的命令（# 为注释）:
  点击 id|x y            双击 x y            长按 id|x y [秒]
  输入 id 文本（先清空）  追加输入 id 文本        清空 id
  滑动 fx fy tx ty [秒]   捏合 cx cy r1 r2
  等待 秒                 截图 [文件名]
  可选 <单步命令>           （失败记为跳过并继续，可与重试组合）
  重试 N [间隔秒] <单步命令>（含首次 N≤5，成功后立即停止）
  循环 N ... 结束循环     （N≤100、嵌套≤16、展开后≤10000 步）
  如果 <断言> ... [否则如果 <断言> ...] [否则 ...] 结束如果
                          （按顺序取第一个成立的分支，最多嵌套 8 层）
  单/双引号可包裹参数；引号内 # 不是注释，支持反斜杠转义引号
  断言文本 id 包含|等于 文本
  断言存在 id             断言不存在 id
  断言数量 <定位> 等于|至少|至多 <数量>
  断言外观 <名称> [阈值%] [像素容差]

定位表达式（把 id 换成任意策略）:
  id=btn.counter  name=登录  label=提交  text=Count: 1
  class=UIButton  xpath=//XCUIElementTypeButton[@name="btn.counter"]
  predicate=type == "XCUIElementTypeButton"
  chain=**/XCUIElementTypeButton[\`name == "btn.counter"\`]

新增:
  查找 <定位>                         输出元素属性
  断言属性 <定位> <属性> 包含|等于 值   e.g. 断言属性 id=slider.demo value 等于 50
  断言显示/断言隐藏/断言可用/断言不可用/断言选中 <定位>
  断言未选中/断言聚焦/断言失焦 <定位>
  等待出现/等待消失/等待显示/等待隐藏/等待可用/等待不可用 <定位> [秒]
  等待选中/等待取消选中/等待聚焦/等待失焦 <定位> [秒]
  等待文本 <定位> 包含|等于 <文本> [秒]
  等待属性 <定位> <属性> 包含|等于 <值> [秒]
  提取变量 <名称> <定位> <属性> <正则>
  设置变量 <名称> <值>（后续用 \${名称} 引用）
  保存变量 <名称> <定位> [属性]
  计算变量 <名称> <表达式>（+ - * / % 与括号，仅数值）
  无障碍检查 [最大问题数]
  性能开始 [间隔秒] / 性能标记 <名称> / 性能结束
  元素截图 <定位> [文件名]             页面源码 [文件名]
  滚动到顶 [定位] / 滚动到底 [定位]
  剪贴板 设置 <文本> / 剪贴板 获取      旋转 横屏|竖屏
  键盘状态   打开链接 <url>   弹窗 接受|关闭|文本   摇一摇   应用状态`;
