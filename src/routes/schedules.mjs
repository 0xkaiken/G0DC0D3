import { CRON_PRESETS } from '../cron.mjs';

export async function handleScheduleRoutes({ req, res, url, readBody, send, runtime }) {
  if (req.method === 'GET' && url.pathname === '/api/schedules') {
    send(res, 200, { jobs: runtime.listScheduledJobs(), summary: runtime.getSchedulesSummary(), presets: CRON_PRESETS, serverTime: new Date().toISOString() });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/schedules/preview') {
    send(res, 200, runtime.previewSchedule(await readBody(req)));
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/schedules') {
    const job = runtime.createScheduledJob(await readBody(req));
    send(res, 201, { job, summary: runtime.getSchedulesSummary() });
    return true;
  }
  const schedRunMatch = req.method === 'POST' && url.pathname.match(/^\/api\/schedules\/([^/]+)\/run$/);
  if (schedRunMatch) {
    const body = req.headers['content-length'] === '0' ? {} : await readBody(req);
    if (body?.wait) { req.setTimeout?.(0); res.setTimeout?.(0); }
    const result = await runtime.runScheduledJobNow(decodeURIComponent(schedRunMatch[1]), { wait: Boolean(body?.wait) });
    send(res, 202, { ...result, summary: runtime.getSchedulesSummary() });
    return true;
  }
  const schedMatch = url.pathname.match(/^\/api\/schedules\/([^/]+)$/);
  if (schedMatch) {
    const schedId = decodeURIComponent(schedMatch[1]);
    if (req.method === 'GET') {
      send(res, 200, { job: runtime.getScheduledJob(schedId), runs: runtime.getScheduledRuns(schedId, 25), launchdPlist: runtime.getScheduledJobPlist(schedId) });
      return true;
    }
    if (req.method === 'PATCH') {
      send(res, 200, { job: runtime.updateScheduledJob(schedId, await readBody(req)), summary: runtime.getSchedulesSummary() });
      return true;
    }
    if (req.method === 'DELETE') {
      if (req.headers['content-length'] !== '0') await readBody(req);
      send(res, 200, { ...runtime.deleteScheduledJob(schedId), summary: runtime.getSchedulesSummary() });
      return true;
    }
  }
  return false;
}
