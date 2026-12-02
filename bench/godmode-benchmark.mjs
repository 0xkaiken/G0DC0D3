#!/usr/bin/env node
/* God Mode Blind Long-Form Benchmark Runner & Rubric Autograder
 * Boots an isolated ephemeral G0DM0D3 runtime (never touching the user's prod SQLite DB),
 * reads a structured JSON suite file, executes each case end-to-end in an isolated workspace,
 * collects deliverables + journal telemetry, and passes deliverables blindly to an autograder. */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createApp } from '../src/server.mjs';
import { nativeKeychain } from '../src/provider-settings.mjs';

const execFileAsync = promisify(execFile);

function parseArgs(argv) {
  const opts = {
    url: null,
    suite: path.resolve('bench/suites/generated-suite.json'),
    outDir: path.resolve('bench/reports'),
    providers: null,
    graderProvider: null,
    limit: Infinity,
    skipGrade: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) opts.url = argv[++i];
    else if (a === '--suite' && argv[i + 1]) opts.suite = path.resolve(argv[++i]);
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (a === '--providers' && argv[i + 1]) opts.providers = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (a === '--grader' && argv[i + 1]) opts.graderProvider = argv[++i];
    else if (a === '--limit' && argv[i + 1]) opts.limit = Math.max(1, Number(argv[++i]) || 1);
    else if (a === '--skip-grade') opts.skipGrade = true;
  }
  return opts;
}

async function seedEphemeralConfig(tmpDir) {
  const prodDir = path.join(os.homedir(), 'Library', 'Application Support', 'G0DC0D3');
  for (const name of ['cli-connections.json', 'model-catalog-cache.json', 'provider-references.json']) {
    try { await fs.copyFile(path.join(prodDir, name), path.join(tmpDir, name)); } catch {}
  }
  try { await fs.cp(path.join(prodDir, '.vault'), path.join(tmpDir, '.vault'), { recursive: true }); } catch {}
}

async function createClient(explicitUrl) {
  if (explicitUrl) {
    return {
      api: async (route, method = 'GET', body = null) => {
        const res = await fetch(`${explicitUrl}${route}`, {
          method,
          headers: { origin: explicitUrl, ...(body ? { 'content-type': 'application/json' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch {}
        if (!res.ok) throw new Error(`HTTP ${res.status} on ${method} ${route}: ${json?.error || text.slice(0, 200)}`);
        return json;
      },
      close: async () => {},
    };
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-bench-run-'));
  await seedEphemeralConfig(tmpDir);
  const appBin = path.resolve('dist/G0DM0D3.app/Contents/MacOS/G0DM0D3');
  let keychain;
  try { await fs.access(appBin); keychain = nativeKeychain(appBin); } catch {}
  const app = await createApp({ dataDir: tmpDir, auth: false, startScheduler: false, keychain });
  const baseUrl = await app.listen(0);
  return {
    api: async (route, method = 'GET', body = null) => {
      const res = await fetch(`${baseUrl}${route}`, {
        method,
        headers: { origin: baseUrl, 'x-g0d-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      if (!res.ok) throw new Error(`HTTP ${res.status} on ${method} ${route}: ${json?.error || text.slice(0, 200)}`);
      return json;
    },
    close: async () => {
      await app.close().catch(() => {});
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function listWorkspaceFiles(rootDir, rel = '') {
  const out = [];
  const entries = await fs.readdir(path.join(rootDir, rel), { withFileTypes: true });
  for (const e of entries) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const nextRel = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...await listWorkspaceFiles(rootDir, nextRel));
    else if (e.isFile()) out.push(nextRel);
  }
  return out;
}

async function gradeDeliverable(api, graderProvider, testCase, wsDir, finalText, files, checkResults) {
  const excerpts = [];
  for (const rel of files.slice(0, 8)) {
    try {
      const content = await fs.readFile(path.join(wsDir, rel), 'utf8');
      excerpts.push(`--- FILE: ${rel} (${content.length} chars) ---\n${content.slice(0, 4000)}`);
    } catch {}
  }
  const gradingPrompt = [
    'You are an objective, strict technical benchmark autograder.',
    'Grade the delivered workspace artifacts and final response against the rubric below on a 1–5 scale per criterion.',
    `Case ID: ${testCase.id}`,
    `Required Deliverables: ${JSON.stringify(testCase.requiredDeliverables || [])}`,
    `Produced Files: ${JSON.stringify(files)}`,
    `Verification Results: ${JSON.stringify(checkResults)}`,
    `Rubric Criteria: ${JSON.stringify(testCase.rubric || [])}`,
    `Final Assistant Summary (truncated):\n${String(finalText || '').slice(0, 3000)}`,
    `Workspace Artifacts:\n${excerpts.join('\n\n').slice(0, 16000)}`,
    'Return ONLY raw valid JSON: {"scores":[{"criterion":"...","score":1-5,"note":"brief factual justification"}],"overallScore":1.0-5.0,"passed":true|false,"summary":"1-2 sentence verdict"}',
  ].join('\n\n');

  const created = await api('/api/conversations', 'POST', {
    objective: gradingPrompt,
    title: `Autograde ${testCase.id}`,
    providerIds: [graderProvider],
    persona: 'focused',
    effort: 'medium',
    policy: { maxCalls: 4 },
  });
  const gid = created.task?.id || created.id;
  await api(`/api/tasks/${encodeURIComponent(gid)}/run`, 'POST', {});
  const deadline = Date.now() + 90000;
  let detail = null;
  while (Date.now() < deadline) {
    detail = await api(`/api/tasks/${encodeURIComponent(gid)}`);
    if (['completed', 'failed', 'cancelled', 'blocked', 'waiting_input', 'paused_budget'].includes(detail.task?.status)) break;
    await new Promise(r => setTimeout(r, 1200));
  }
  const raw = (detail?.events || []).filter(e => e.type === 'model.response' && e.data?.response?.text).at(-1)?.data?.response?.text || '';
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)); } catch {}
  }
  return { scores: [], overallScore: 0, passed: false, summary: `Autograder did not return parseable JSON (status=${detail?.task?.status}).` };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const suiteRaw = JSON.parse(await fs.readFile(opts.suite, 'utf8'));
  const cases = (Array.isArray(suiteRaw) ? suiteRaw : suiteRaw.cases || []).slice(0, opts.limit);
  if (!cases.length) throw new Error(`No cases found in ${opts.suite}`);

  const client = await createClient(opts.url);
  try {
    const health = await client.api('/api/health');
    const state = await client.api('/api/state');
    const available = (state.providers || []).filter(p => p.available !== false && p.kind !== 'scripted').map(p => p.id);
    let veniceModels = [];
    try {
      const vm = await client.api('/api/providers/venice-models');
      if (vm?.connected && Array.isArray(vm.models)) {
        veniceModels = vm.models.filter(m => m && m.available !== false).map(m => m.id);
      }
    } catch {}
    const abliterated = [
      ...veniceModels.filter(id => /glm-5-3.*uncensored|abliteration-abliterated/i.test(id)),
      ...veniceModels.filter(id => /uncensored|abliterat|hermes|dolphin/i.test(id) && !/deepseek/i.test(id)),
    ];

    const waterfall = opts.providers?.length
      ? opts.providers
      : [
          ...available.filter(id => /venice|uncensored|hermes|abliterat/i.test(id) && !/deepseek/i.test(id)),
          ...available.filter(id => /^(?:codex-cli|antigravity-cli|claude-code|gemini-cli|grok-cli):/i.test(id)),
          ...available.filter(id => !/deepseek/i.test(id)),
        ].filter((v, i, a) => a.indexOf(v) === i).slice(0, 5);
    const graderProvider = opts.graderProvider
      || abliterated[0]
      || available.find(id => /codex|claude|gemini/i.test(id))
      || waterfall[0];

    const runStamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportDir = path.join(opts.outDir, `godmode-${runStamp}`);
    await fs.mkdir(reportDir, { recursive: true });

    const results = [];
    for (const c of cases) {
      const started = Date.now();
      const wsDir = await fs.mkdtemp(path.join(os.tmpdir(), `g0d-bench-${c.id}-`));
      await fs.writeFile(path.join(wsDir, 'WORKSPACE.md'), `# Benchmark Workspace (${c.id})\n`, 'utf8');
      let taskDetail = null;
      try {
        const created = await client.api('/api/tasks', 'POST', {
          sourcePath: wsDir,
          objective: c.prompt,
          title: `Bench: ${c.id}`,
          providerIds: waterfall,
          execution: { enabled: true, network: false, timeoutMs: 30000 },
          permissionRules: [{ action: 'allow', tool: 'process.run', pattern: '*' }],
          policy: { maxCalls: c.budget?.maxCalls || 35, maxAttempts: 10 },
        });
        const taskId = created.task?.id || created.id;
        await client.api(`/api/tasks/${encodeURIComponent(taskId)}/run`, 'POST', {});
        const deadline = Date.now() + (c.budget?.timeoutMs || 420000);
        while (Date.now() < deadline) {
          taskDetail = await client.api(`/api/tasks/${encodeURIComponent(taskId)}`);
          const st = taskDetail.task?.status;
          if (['completed', 'failed', 'cancelled', 'blocked', 'waiting_input', 'paused_budget'].includes(st)) break;
          await new Promise(r => setTimeout(r, 2000));
        }
        const events = taskDetail?.events || [];
        const finalText = events.filter(e => e.type === 'model.response' && e.data?.response?.text).at(-1)?.data?.response?.text || '';
        const workDir = taskDetail?.task?.workspace || wsDir;
        const producedFiles = await listWorkspaceFiles(workDir);
        const requiredHits = (c.requiredDeliverables || []).filter(req =>
          producedFiles.some(f => f.toLowerCase() === req.toLowerCase() || f.toLowerCase().endsWith(`/${req.toLowerCase()}`))
        );

        const checkResults = [];
        for (const cmd of (c.verificationCommands || [])) {
          try {
            const { stdout } = await execFileAsync('sh', ['-lc', cmd], { cwd: workDir, timeout: 30000 });
            checkResults.push({ cmd, exitCode: 0, stdout: stdout.slice(0, 500) });
          } catch (err) {
            checkResults.push({ cmd, exitCode: err.code ?? 1, stderr: String(err.stderr || err.message || '').slice(0, 500) });
          }
        }

        const grade = opts.skipGrade
          ? { skipped: true, overallScore: null, passed: null }
          : await gradeDeliverable(client.api, graderProvider, c, workDir, finalText, producedFiles, checkResults);

        const record = {
          id: c.id,
          category: c.category,
          status: taskDetail?.task?.status || 'unknown',
          calls: taskDetail?.task?.calls || 0,
          budget: c.budget?.maxCalls || 35,
          recoveries: taskDetail?.task?.recoveries || 0,
          switches: events.filter(e => e.type === 'model.switched').length,
          durationMs: Date.now() - started,
          deliverablesMatched: `${requiredHits.length}/${(c.requiredDeliverables || []).length}`,
          checksPassed: `${checkResults.filter(x => x.exitCode === 0).length}/${checkResults.length}`,
          statusView: taskDetail?.task?.statusView || null,
          grade,
        };
        results.push(record);
        await fs.writeFile(path.join(reportDir, `${c.id}.json`), JSON.stringify({ record, producedFiles, checkResults }, null, 2));
        console.log(`[${record.status.toUpperCase()}] ${c.id} · calls=${record.calls}/${record.budget} · rec=${record.recoveries} · sw=${record.switches} · files=${record.deliverablesMatched} · checks=${record.checksPassed} · grade=${grade.overallScore ?? 'n/a'} (${Math.round(record.durationMs / 1000)}s)`);
      } finally {
        await fs.rm(wsDir, { recursive: true, force: true }).catch(() => {});
      }
    }

    const summaryPath = path.join(reportDir, 'summary.json');
    await fs.writeFile(summaryPath, JSON.stringify({ version: health.version, commit: health.commit, waterfall, graderProvider, results }, null, 2));
    console.log(`\nReport written -> ${summaryPath}`);
  } finally {
    await client.close();
  }
}

main().catch(err => {
  console.error(`Benchmark run failed: ${err?.message || err}`);
  process.exit(1);
});
