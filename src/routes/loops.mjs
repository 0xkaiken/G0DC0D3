import {
  DREAM_PRESETS,
  probeHardwareProfile,
  recommendLocalDreamModels,
} from '../dream.mjs';

export async function handleLoopsRoutes({
  req,
  res,
  url,
  readBody,
  send,
  runtime,
  northStar,
  dreams,
  twin,
  autopilot,
  localProviders,
  providers,
  dataDir,
}) {
  if (req.method === 'GET' && url.pathname === '/api/loops/overview') {
    const dreamSummary = dreams.summary();
    const schedSummary = runtime.getSchedulesSummary();
    const nsSummary = northStar.summary();
    const autopilotSummary = autopilot?.summary?.() || { running: 0, total: 0 };
    const activeCount = (dreamSummary.running || 0)
      + (nsSummary.running || 0)
      + (schedSummary.running || 0)
      + (autopilotSummary.running || 0);
    send(res, 200, {
      dreams: dreams.listDreams(),
      dreamSummary,
      presets: DREAM_PRESETS,
      schedules: runtime.listScheduledJobs(),
      schedulesSummary: schedSummary,
      northstar: northStar.listRuns(),
      northstarSummary: nsSummary,
      twin: twin.getState(),
      autopilots: autopilot?.listTasks?.() || [],
      autopilotSummary,
      autopilotSettings: autopilot?.getSettings?.() || { defaultUseTwin: false, defaultDurationMinutes: 120 },
      activeCount,
      unreadReports: dreamSummary.unreadReports || 0,
      serverTime: new Date().toISOString(),
    });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/autopilot') {
    send(res, 200, {
      autopilots: autopilot?.listTasks?.() || [],
      summary: autopilot?.summary?.() || { running: 0, total: 0 },
      settings: autopilot?.getSettings?.() || { defaultUseTwin: false, defaultDurationMinutes: 120 },
    });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/autopilot/settings') {
    send(res, 200, { settings: autopilot?.getSettings?.() || { defaultUseTwin: false, defaultDurationMinutes: 120 } });
    return true;
  }

  if (req.method === 'PATCH' && url.pathname === '/api/autopilot/settings') {
    const body = await readBody(req);
    const settings = autopilot?.updateSettings?.(body) || { defaultUseTwin: false, defaultDurationMinutes: 120 };
    send(res, 200, { settings });
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/loops/pause-all') {
    await readBody(req);
    const pausedDreams = await dreams.pauseAll('Paused via Loops kill switch');
    const pausedAutopilots = autopilot?.pauseAll?.('Paused via Loops kill switch') || [];
    const pausedNorthStar = [];
    for (const run of northStar.listRuns()) {
      if (run.status === 'running') {
        try {
          await northStar.pauseRun(run.id, 'Paused via Loops kill switch');
          pausedNorthStar.push(run.id);
        } catch {}
      }
    }
    send(res, 200, {
      pausedDreams,
      pausedNorthStar,
      pausedAutopilots,
      dreamSummary: dreams.summary(),
      northstarSummary: northStar.summary(),
      autopilotSummary: autopilot?.summary?.() || { running: 0, total: 0 },
    });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/dreams/hardware') {
    const hardware = await probeHardwareProfile({ dataDir });
    const discovered = localProviders
      ? await localProviders.discover({ privacy: runtime.getPrivacy().settings }).catch(() => null)
      : null;
    const registered = providers ? [...providers.values()] : [];
    const recommendation = recommendLocalDreamModels(hardware, discovered, registered);
    send(res, 200, recommendation);
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/dreams/local/approve-load') {
    const body = await readBody(req);
    if (body.approved !== true) {
      throw Object.assign(new Error('Explicit user approval (approved: true) is required before downloading a local model.'), { status: 400, code: 'APPROVAL_REQUIRED' });
    }
    const model = String(body.model || '').trim();
    if (!model) {
      throw Object.assign(new Error('Provide a local model tag to pull and load.'), { status: 400, code: 'INVALID_MODEL' });
    }
    if (!localProviders) {
      throw Object.assign(new Error('Local provider manager is unavailable.'), { status: 503, code: 'LOCAL_UNAVAILABLE' });
    }
    req.setTimeout?.(0);
    res.setTimeout?.(0);
    const pulled = await localProviders.pullOllamaModel({
      model,
      baseUrl: body.baseUrl || 'http://127.0.0.1:11434',
      privacy: runtime.getPrivacy().settings,
    });
    send(res, 200, { ok: true, ...pulled });
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/dreams') {
    send(res, 200, { dreams: dreams.listDreams(), summary: dreams.summary(), presets: DREAM_PRESETS });
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/dreams') {
    const body = await readBody(req);
    const dream = await dreams.createDream(body, { autoStart: Boolean(body.autoStart) });
    send(res, 201, { dream, summary: dreams.summary() });
    return true;
  }

  const dreamMatch = url.pathname.match(/^\/api\/dreams\/([a-zA-Z0-9_-]{4,64})(?:\/(start|pause|resume|steer|read-report))?$/);
  if (dreamMatch) {
    const dreamId = decodeURIComponent(dreamMatch[1]);
    const action = dreamMatch[2] || '';
    if (req.method === 'GET' && !action) {
      send(res, 200, { dream: dreams.getDream(dreamId), summary: dreams.summary() });
      return true;
    }
    if (req.method === 'DELETE' && !action) {
      send(res, 200, { ...(await dreams.deleteDream(dreamId)), summary: dreams.summary() });
      return true;
    }
    if (req.method === 'POST' && action === 'start') {
      await readBody(req);
      send(res, 200, { dream: dreams.startDream(dreamId), summary: dreams.summary() });
      return true;
    }
    if (req.method === 'POST' && action === 'resume') {
      await readBody(req);
      send(res, 200, { dream: dreams.resumeDream(dreamId), summary: dreams.summary() });
      return true;
    }
    if (req.method === 'POST' && action === 'pause') {
      const body = await readBody(req);
      send(res, 200, { dream: await dreams.pauseDream(dreamId, body.reason), summary: dreams.summary() });
      return true;
    }
    if (req.method === 'POST' && action === 'steer') {
      const body = await readBody(req);
      send(res, 200, { dream: await dreams.steerDream(dreamId, body.note), summary: dreams.summary() });
      return true;
    }
    if (req.method === 'POST' && action === 'read-report') {
      await readBody(req);
      send(res, 200, { dream: await dreams.markReportRead(dreamId), summary: dreams.summary() });
      return true;
    }
  }

  // Overseer Twin (Opt-in Autopilot Prototype)
  if (req.method === 'GET' && url.pathname === '/api/twin') {
    send(res, 200, { twin: twin.getState() });
    return true;
  }
  if (req.method === 'PATCH' && url.pathname === '/api/twin') {
    const body = await readBody(req);
    send(res, 200, { twin: await twin.updateSettings(body) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/twin/synthesize') {
    await readBody(req);
    send(res, 200, { twin: await twin.synthesize() });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/twin/suggest') {
    const body = await readBody(req);
    send(res, 200, await twin.suggestNextPrompts(body.taskId || ''));
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/twin/step') {
    const body = await readBody(req);
    send(res, 200, await twin.runAutopilotStep(body.taskId || '', { customPrompt: body.prompt || '' }));
    return true;
  }

  return false;
}
