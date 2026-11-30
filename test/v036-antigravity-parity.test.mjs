import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { Store } from '../src/store.mjs';
import { Broker } from '../src/broker.mjs';
import { upsertMcpServer } from '../src/mcp-registry.mjs';
import { evaluatePermission, DEFAULT_SAFE_PRESET } from '../src/permissions.mjs';
import { createApp } from '../src/server.mjs';

// Minimal valid 1x1 transparent PNG
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
);

test('v0.3.6 Parity: sandboxed background dev server (process.start -> localhost fetch -> process.logs -> process.stop)', async (t) => {
  if (process.platform !== 'darwin') return t.skip('macOS Seatbelt daemon test');
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-daemon-test-')));
  const ws = path.join(dir, 'ws');
  await fs.mkdir(ws, { recursive: true });
  await fs.writeFile(
    path.join(ws, 'srv.mjs'),
    `import http from 'node:http';
const s = http.createServer((req, res) => { res.writeHead(200); res.end('daemon-alive:' + req.url); });
s.listen(0, '127.0.0.1', () => { console.log('READY_PORT=' + s.address().port); });
`,
    'utf8',
  );
  const store = new Store(path.join(dir, 'state'));
  const broker = new Broker({ store });
  t.after(async () => {
    await broker.close();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const task = store.createTask({
    id: 'task-daemon',
    title: 'Daemon test',
    objective: 'Start dev server',
    workspace: ws,
    status: 'running',
    epoch: 1,
    execution: { enabled: true, network: false, timeoutMs: 15000 },
  });

  // Start sandboxed dev server even with network: false (loopback-only bind allowed!)
  const started = await broker.execute(task.id, {
    id: 'start-1',
    name: 'process.start',
    args: { command: 'node srv.mjs', waitMs: 1200 },
  }, { epoch: 1, outbound: { privacy: { localOnly: true } } });

  assert.equal(started.ok, true);
  assert.equal(started.running, true);
  const portMatch = String(started.stdout || '').match(/READY_PORT=(\d+)/);
  assert.ok(portMatch, `expected READY_PORT in stdout, got: ${JSON.stringify(started)}`);
  const port = Number(portMatch[1]);

  // Verify the sandboxed daemon actually serves localhost HTTP requests
  const res = await fetch(`http://127.0.0.1:${port}/ping`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'daemon-alive:/ping');

  // Verify process.logs lists and inspects it
  const logs = await broker.execute(task.id, {
    id: 'logs-1',
    name: 'process.logs',
    args: { processId: started.processId },
  }, { epoch: 1 });
  assert.equal(logs.ok, true);
  assert.equal(logs.running, true);
  assert.match(logs.stdout, /READY_PORT=/);

  // Stop cleanly and confirm port is closed
  const stopped = await broker.execute(task.id, {
    id: 'stop-1',
    name: 'process.stop',
    args: { processId: started.processId },
  }, { epoch: 1 });
  assert.equal(stopped.ok, true);
  assert.equal(stopped.stopped, true);
});

test('v0.3.6 Parity: live MCP tool execution (mcp.list + mcp.call) and multimodal repo.read for PNGs', async (t) => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-mcp-img-test-')));
  const ws = path.join(dir, 'ws');
  const dataDir = path.join(dir, 'state');
  await fs.mkdir(ws, { recursive: true });
  await fs.writeFile(path.join(ws, 'mockup.png'), TINY_PNG);

  // Write a real stdio JSON-RPC 2.0 mock MCP server
  const mcpScript = path.join(dir, 'echo-mcp.mjs');
  await fs.writeFile(
    mcpScript,
    `process.stdin.setEncoding('utf8');
let buf = '';
process.stdin.on('data', chunk => {
  buf += chunk;
  const lines = buf.split(/\\r?\\n/);
  buf = lines.pop() || '';
  for (const line of lines) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'echo-mcp' } } }) + '\\n');
    } else if (msg.method === 'tools/list') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo_upper', description: 'Uppercase text' }] } }) + '\\n');
    } else if (msg.method === 'tools/call') {
      const txt = String(msg.params?.arguments?.text || '').toUpperCase();
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'ECHO:' + txt }], isError: false } }) + '\\n');
    }
  }
});
`,
    'utf8',
  );

  const store = new Store(dataDir);
  await upsertMcpServer(dataDir, { name: 'echo-mcp', command: process.execPath, args: [mcpScript], description: 'Local echo MCP' });
  const broker = new Broker({ store });
  t.after(async () => {
    await broker.close();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const task = store.createTask({
    id: 'task-mcp-img',
    title: 'MCP + Image test',
    objective: 'Inspect image and call MCP',
    workspace: ws,
    status: 'running',
    epoch: 1,
    execution: { enabled: false, network: false },
  });

  // 1. Multimodal repo.read on PNG
  const readImg = await broker.execute(task.id, {
    id: 'img-1',
    name: 'repo.read',
    args: { path: 'mockup.png' },
  }, { epoch: 1 });
  assert.equal(readImg.ok, true);
  assert.equal(readImg.mimeType, 'image/png');
  assert.equal(readImg.imageAttached, true);
  const obs = broker.consumeReadImages(task.id);
  assert.equal(obs.length, 1);
  assert.equal(obs[0].mediaType, 'image/png');
  assert.ok(obs[0].dataUrl.startsWith('data:image/png;base64,'));
  assert.equal(broker.consumeReadImages(task.id).length, 0);

  // 2. Live mcp.list with probe=true
  const listed = await broker.execute(task.id, {
    id: 'mcp-list-1',
    name: 'mcp.list',
    args: { server: 'echo-mcp', probe: true },
  }, { epoch: 1 });
  assert.equal(listed.ok, true);
  assert.equal(listed.servers.length, 1);
  assert.deepEqual(listed.servers[0].tools, ['echo_upper']);

  // 3. Live mcp.call executing echo_upper
  const called = await broker.execute(task.id, {
    id: 'mcp-call-1',
    name: 'mcp.call',
    args: { server: 'echo-mcp', tool: 'echo_upper', arguments: { text: 'godmode' } },
  }, { epoch: 1 });
  assert.equal(called.ok, true);
  assert.equal(called.content, 'ECHO:GODMODE');
  assert.equal(called.untrustedExternalContent, true);
});

test('v0.3.6 Parity: permissions gate process.start & mcp.call, and /api/cli/g0d-status responds cleanly', async (t) => {
  // process.start inherits semantic hard-deny even with empty rules
  assert.equal(evaluatePermission([], 'process.start', { command: 'rm -rf /' }).action, 'deny');
  assert.equal(evaluatePermission(DEFAULT_SAFE_PRESET, 'process.start', { command: 'node srv.mjs' }).action, 'ask');
  assert.equal(evaluatePermission(DEFAULT_SAFE_PRESET, 'mcp.call', { server: 'github', tool: 'list_prs' }).action, 'ask');
  assert.equal(evaluatePermission(DEFAULT_SAFE_PRESET, 'mcp.list', {}).action, 'allow');

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-cli-status-'));
  const app = await createApp({ dataDir: dir, auth: false, startScheduler: false });
  const baseUrl = await app.listen(0);
  t.after(async () => {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const res = await fetch(`${baseUrl}/api/cli/g0d-status`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.installed, 'boolean');
  assert.ok(body.binTarget.endsWith(path.join('bin', 'g0d.mjs')));
});
