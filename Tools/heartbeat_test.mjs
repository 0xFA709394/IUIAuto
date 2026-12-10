#!/usr/bin/env node
/** 心跳看门狗端到端：服务端不自动回 pong，App 应在约 31s 后重连。 */
import { WebSocketServer } from 'ws';
import { ensurePortFree, handleListenError, tryWakeApp } from './iua_ports.js';

const PORT = 9800;
await ensurePortFree(PORT, { takeover: process.argv.includes('--takeover'), label: '心跳测试端口' });

const wss = new WebSocketServer({ port: PORT, path: '/ws', autoPong: false });
wss.on('error', (error) => handleListenError(error, PORT));
let firstConnectedAt = 0;
let connections = 0;

const timeout = setTimeout(() => {
  console.error(`✗ 50s 内未发生第二次连接（实际连接数 ${connections}）`);
  process.exit(1);
}, 50000);

const wakeTimer = setTimeout(async () => {
  if (connections === 0) await tryWakeApp().catch(() => false);
}, 3000);

wss.on('connection', () => {
  connections += 1;
  if (connections === 1) {
    firstConnectedAt = Date.now();
    console.log('[heartbeat_test] 首次连接，已禁用自动 pong；等待心跳超时…');
    return;
  }

  const elapsed = (Date.now() - firstConnectedAt) / 1000;
  const pass = elapsed >= 25 && elapsed <= 45;
  console.log(`${pass ? '✓' : '✗'} 心跳失效后自动重连：${elapsed.toFixed(1)}s，连接数 ${connections}`);
  clearTimeout(timeout);
  clearTimeout(wakeTimer);
  process.exit(pass ? 0 : 1);
});

console.log('[heartbeat_test] 监听 9800，autoPong=false，等待 App…');
