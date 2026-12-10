#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseScript } from './iua_dsl.js';
import { createReport, toJUnit, writeReports } from './iua_report.js';
import { runSteps } from './iua_runner.js';

const steps = parseScript('探活\n断言存在 btn.counter\n截图 result.png');
const outcome = {
  ok: false,
  total: 3,
  passed: 1,
  results: [
    { index: 0, line: 1, kind: 'action', desc: 'ping <ok>', pass: true, attempts: 2, durationMs: 12, detail: '', aborted: false },
    { index: 1, line: 2, kind: 'assert', desc: '断言存在 btn.counter', pass: false, attempts: 3, durationMs: 34, detail: '缺失 <btn> & "焦点"', aborted: true },
  ],
};
const report = createReport({
  scriptFile: 'demo.txt', steps, outcome,
  startedAt: new Date(Date.now() - 100), finishedAt: new Date(),
  performance: { sampleCount: 1, marks: [] }, xctrace: null,
});
assert.equal(report.status, 'failed');
assert.deepEqual(report.summary, { total: 3, passed: 1, failed: 1, skipped: 1 });
assert.equal(report.steps[0].attempts, 2);
assert.equal(report.steps[1].durationMs, 34);
assert.equal(report.performance.sampleCount, 1);

const xml = toJUnit(report, steps);
assert.match(xml, /<testsuite[^>]*tests="3"[^>]*failures="1"[^>]*skipped="1"/);
assert.match(xml, /缺失 &lt;btn&gt; &amp; &quot;焦点&quot;/);
assert.match(xml, /<skipped\/>/);
assert.match(xml, /time="0.034"/);

const directory = mkdtempSync(join(process.cwd(), '.report-test-'));
try {
  const jsonPath = join(directory, 'nested', 'report.json');
  const junitPath = join(directory, 'nested', 'report.xml');
  const written = writeReports({ jsonPath, junitPath, report, steps });
  assert.equal(written.length, 2);
  const saved = JSON.parse(readFileSync(jsonPath, 'utf8'));
  assert.equal(saved.schemaVersion, 1);
  assert.equal(saved.summary.failed, 1);
    assert.match(readFileSync(junitPath, 'utf8'), /<failure/);
  const emptyOutcome = await runSteps([]);
  const emptyReport = createReport({ scriptFile: 'empty.txt', steps: [], outcome: emptyOutcome, startedAt: new Date() });
  assert.equal(emptyReport.summary.failed, 1);
  assert.match(toJUnit(emptyReport, []), /tests="1"[^>]*failures="1"/);
  const optionalOutcome = await runSteps(parseScript('可选 断言存在 missing\n探活'), async (action) => (
    action === 'ping' ? { ok: true } : { ok: false, error: '不存在' }
  ));
  const optionalReport = createReport({ scriptFile: 'optional.txt', steps: [], outcome: optionalOutcome, startedAt: new Date() });
  assert.equal(optionalReport.summary.failed, 0);
  assert.equal(optionalReport.summary.skipped, 1);
  assert.match(toJUnit(optionalReport, []), /failures="0"[^>]*skipped="1"/);
  assert.equal(readdirSync(join(directory, 'nested')).some((name) => name.endsWith('.tmp')), false);
} finally {
  rmSync(directory, { recursive: true, force: true });
}

console.log('报告回归通过（JSON/JUnit/重试/耗时/失败/跳过/XML 转义/原子写入）');
