import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export function stepDescription(step = {}) {
  if (step.type === 'extract_variable') return `提取变量 ${step.name} ${step.locator?.value ?? ''}.${step.attribute}`;
  if (step.type === 'set_variable') return `设置变量 ${step.name}`;
  if (step.type === 'variable') return `保存变量 ${step.name} ${step.locator?.value ?? ''}.${step.attribute ?? 'text'}`;
  if (step.type === 'action') return `${step.action ?? ''} ${JSON.stringify(step.params ?? {})}`;
  if (step.type === 'assert') return `断言 ${step.kind} ${step.locator?.value ?? step.identifier ?? ''} ${step.value ?? ''}`.trim();
  if (step.type === 'look') return `断言外观 ${step.name}`;
  if (step.type === 'if') {
    const first = step.branches?.[0]?.condition ?? step.condition ?? {};
    const more = (step.branches?.length ?? 1) > 1 ? ` 等 ${step.branches.length} 个条件` : '';
    return `如果 ${stepDescription(first)}${more}`;
  }
  if (step.type === 'shot') return `截图 ${step.file ?? ''}`;
  if (step.type === 'source') return `页面源码 ${step.file ?? ''}`;
  if (step.type === 'element_shot') return `元素截图 ${step.file ?? ''}`;
  return step.type || 'step';
}

export function createReport({ scriptFile, steps = [], outcome, startedAt, finishedAt = new Date(), performance = null, xctrace = null }) {
  const results = outcome?.results ?? [];
  const failed = results.filter((result) => !result.pass && !result.skipped).length;
  const optionalSkipped = results.filter((result) => result.skipped).length;
  const skipped = Math.max((outcome?.total ?? steps.length) - results.length, 0) + optionalSkipped;
  return {
    schemaVersion: 1,
    tool: { name: 'IUIAuto', reportFormat: 'json' },
    script: { path: scriptFile, name: basename(scriptFile || 'script') },
    status: outcome?.ok ? 'passed' : 'failed',
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date(finishedAt).toISOString(),
    durationMs: Math.max(new Date(finishedAt).getTime() - new Date(startedAt).getTime(), 0),
    summary: {
      total: outcome?.total ?? steps.length,
      passed: outcome?.passed ?? 0,
      failed,
      skipped,
    },
    steps: results.map((result) => ({
      index: result.index,
      line: result.line,
      kind: result.kind,
      description: result.desc,
      status: result.skipped ? 'skipped' : (result.pass ? 'passed' : 'failed'),
      attempts: result.attempts ?? 1,
      durationMs: result.durationMs ?? 0,
      detail: result.detail || null,
      aborted: !!result.aborted,
    })),
    performance,
    xctrace,
  };
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function toJUnit(report, steps = []) {
  const executed = new Map(report.steps.map((step) => [step.index, step]));
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  lines.push(`<testsuite name="${xmlEscape(`IUIAuto: ${report.script.name}`)}" tests="${report.summary.total}" failures="${report.summary.failed}" errors="0" skipped="${report.summary.skipped}" time="${(report.durationMs / 1000).toFixed(3)}" timestamp="${xmlEscape(report.finishedAt)}">`);
  for (let index = 0; index < report.summary.total; index++) {
    const step = steps[index] ?? {};
    const result = executed.get(index);
    const name = result?.description ?? stepDescription(step);
    const line = result?.line ?? step.line ?? 0;
    const kind = result?.kind ?? step.type ?? 'action';
    lines.push(`  <testcase classname="${xmlEscape(`IUIAuto.${kind}`)}" name="${xmlEscape(`L${line} ${name}`)}" time="${((result?.durationMs ?? 0) / 1000).toFixed(3)}">`);
    if (result && result.status === 'failed') {
      const message = result.detail || '步骤失败';
      lines.push(`    <failure message="${xmlEscape(message)}">${xmlEscape(message)}</failure>`);
    } else if (!result || result.skipped) {
      lines.push('    <skipped/>');
    }
    lines.push('  </testcase>');
  }
  lines.push('</testsuite>');
  return lines.join('\n') + '\n';
}

function writeAtomic(filePath, content) {
  const target = resolve(filePath);
  const directory = dirname(target);
  mkdirSync(directory, { recursive: true });
  const temporary = `${target}.${process.pid}-${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content, 'utf8');
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  return target;
}

export function writeReports({ jsonPath = null, junitPath = null, report, steps = [] }) {
  const written = [];
  if (jsonPath) {
    const path = writeAtomic(jsonPath, JSON.stringify(report, null, 2) + '\n');
    written.push({ format: 'json', path });
  }
  if (junitPath) {
    const path = writeAtomic(junitPath, toJUnit(report, steps));
    written.push({ format: 'junit', path });
  }
  return written;
}
