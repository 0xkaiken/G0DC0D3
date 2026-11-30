import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AcpClient } from '../src/acp-client.mjs';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');

async function writeMockAcpServer(dir, behavior) {
  const script = path.join(dir, `mock-acp-${behavior}.mjs`);
  const code = `
import readline from 'node:readline';
const mode = ${JSON.stringify(behavior)};
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let cancelled = false;

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    return;
  }
  if (msg.method === 'session/new') {
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-1' } });
    return;
  }
  if (msg.method === 'session/cancel') {
    cancelled = true;
    return;
  }
  if (msg.method === 'session/prompt') {
    const id = msg.id;
    const sessionId = msg.params.sessionId;
    if (mode === 'sustained_reasoning') {
      // Emit 64,000 chars of reasoning across 16 ticks (exceeding the old 48K-char / idle window)
      // while staying active on each tick, then emit the final answer text.
      let i = 0;
      const timer = setInterval(() => {
        if (cancelled) { clearInterval(timer); return; }
        i += 1;
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'R'.repeat(4000) } } },
        });
        if (i >= 16) {
          clearInterval(timer);
          send({
            jsonrpc: '2.0',
            method: 'session/update',
            params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Final verified answer after deep reasoning.' } } },
          });
          send({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } });
        }
      }, 25);
      return;
    }
    if (mode === 'idle_stall') {
      // Emit one initial thought chunk then go completely silent forever.
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Starting...' } } },
      });
      return;
    }
    if (mode === 'exceed_deadline') {
      // Keep emitting reasoning chunks forever so idle timer never fires, testing hard task deadline.
      const timer = setInterval(() => {
        if (cancelled) { clearInterval(timer); return; }
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Still thinking...' } } },
        });
      }, 30);
      return;
    }
  }
});
`;
  await fs.writeFile(script, code, 'utf8');
  return script;
}

test('ACP sustained reasoning beyond old 48K/cutoff succeeds while idle streams and hard deadlines still terminate', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-acp-reasoning-'));
  try {
    // 1. Sustained reasoning (64K chars across 400ms with 150ms idleTimeoutMs & 5000ms hard deadline) MUST succeed
    const sustainedScript = await writeMockAcpServer(dir, 'sustained_reasoning');
    const c1 = new AcpClient({ binary: process.execPath, args: [sustainedScript], cwd: dir });
    try {
      const { sessionId } = await c1.createSession({ cwd: dir });
      const res = await c1.prompt({
        sessionId,
        text: 'Solve complex scheduling problem',
        timeoutMs: 5000,
        idleTimeoutMs: 150,
        effort: 'high',
      });
      assert.equal(res.text, 'Final verified answer after deep reasoning.');
      assert.ok(res.reasoning.length >= 60000, `Expected >=60K reasoning chars without premature cutoff, got ${res.reasoning.length}`);
    } finally {
      await c1.close();
    }

    // 2. Genuinely idle stream MUST still terminate with STREAM_IDLE_TIMEOUT
    const idleScript = await writeMockAcpServer(dir, 'idle_stall');
    const c2 = new AcpClient({ binary: process.execPath, args: [idleScript], cwd: dir });
    try {
      const { sessionId } = await c2.createSession({ cwd: dir });
      await assert.rejects(
        () => c2.prompt({ sessionId, text: 'Stall test', timeoutMs: 5000, idleTimeoutMs: 180 }),
        (err) => err?.code === 'STREAM_IDLE_TIMEOUT',
      );
    } finally {
      await c2.close();
    }

    // 3. Actively streaming past hard task deadline MUST still terminate with ETIMEDOUT
    const deadlineScript = await writeMockAcpServer(dir, 'exceed_deadline');
    const c3 = new AcpClient({ binary: process.execPath, args: [deadlineScript], cwd: dir });
    try {
      const { sessionId } = await c3.createSession({ cwd: dir });
      await assert.rejects(
        () => c3.prompt({ sessionId, text: 'Deadline test', timeoutMs: 250, idleTimeoutMs: 150 }),
        (err) => err?.code === 'ETIMEDOUT',
      );
    } finally {
      await c3.close();
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('bench/smoke-deep.mjs exits nonzero and reports incomplete checks when browser startup fails', async () => {
  let exitCode = 0;
  let stderr = '';
  let stdout = '';
  try {
    const out = await execFileAsync(process.execPath, [path.join(ROOT, 'bench', 'smoke-deep.mjs')], {
      cwd: ROOT,
      env: { ...process.env, G0D_BROWSER_PATH: '/usr/bin/false' },
      timeout: 30000,
    });
    stdout = out.stdout;
    stderr = out.stderr;
  } catch (err) {
    exitCode = Number(err.code || 1);
    stdout = String(err.stdout || '');
    stderr = String(err.stderr || '');
  }
  assert.notEqual(exitCode, 0, `smoke-deep.mjs must exit nonzero on browser startup failure; got 0 (stdout=${stdout})`);
  assert.match(stderr, /Deep !SMOKE checks did not complete/i, `Expected clear incomplete-checks error in stderr, got: ${stderr}`);
});
