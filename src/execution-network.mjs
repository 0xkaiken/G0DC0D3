import http from 'node:http';
import net from 'node:net';
import { lookup } from 'node:dns/promises';
import { randomBytes } from 'node:crypto';
import { chmod } from 'node:fs/promises';
import { checkTargetScope } from './privacy.mjs';

/** The same network decision is used by foreground commands, daemons and MCP. */
export function executionNetworkPolicy(execution, privacy) {
  if (!execution?.network || privacy?.localOnly) return { mode: 'offline' };
  const scopeAllow = [...(privacy?.scopeAllow || [])];
  const scopeDeny = [...(privacy?.scopeDeny || [])];
  return scopeAllow.length || scopeDeny.length
    ? { mode: 'scoped', scopeAllow, scopeDeny }
    : { mode: 'unrestricted' };
}

export function proxyEnvironment(url) {
  return { HTTP_PROXY: url, HTTPS_PROXY: url, ALL_PROXY: url, http_proxy: url, https_proxy: url, all_proxy: url, NO_PROXY: '', no_proxy: '' };
}

/** A private, per-execution HTTP/CONNECT proxy. The OS sandbox denies direct
 * sockets; environment variables alone are never treated as enforcement.
 * Resolve once, validate every address, then connect to the pinned address.
 * CONNECT is a byte tunnel, not TLS interception or a content/DLP filter.
 */
export async function createExecutionProxy(policy, { socketPath = null } = {}) {
  const token = randomBytes(24).toString('hex');
  const authorization = `Basic ${Buffer.from(`g0d:${token}`).toString('base64')}`;
  const sockets = new Set();
  let resolving = 0;
  let closed = false;
  const track = socket => {
    if (sockets.size >= 128) { socket.destroy(); return socket; }
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setTimeout(60_000, () => socket.destroy());
    return socket;
  };
  async function destination(raw) {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsupported proxy destination');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const decision = checkTargetScope(url.href, policy);
    if (!decision.allowed) throw new Error(decision.code);
    if (resolving >= 32) throw new Error('Too many pending destinations');
    resolving++;
    let timer;
    let addresses;
    try {
      addresses = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await Promise.race([
        lookup(host, { all: true, verbatim: true }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('DNS timeout')), 5000); }),
      ]);
    } finally { resolving--; clearTimeout(timer); }
    if (!addresses.length) throw new Error('No destination address');
    // A DNS name must not evade an explicitly excluded IP address.
    for (const { address } of addresses) {
      const authority = net.isIP(address) === 6 ? `[${address}]` : address;
      const aliases = [`http://${authority}`];
      // The OS routes IPv4-mapped IPv6 to the IPv4 peer. Apply IP exclusions
      // to that address as well, not just to the textual IPv6 spelling.
      const canonical = new URL(aliases[0]).hostname.replace(/^\[|\]$/g, '');
      const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
      if (mapped) {
        const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
        aliases.push(`http://${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
      }
      if (aliases.some(url => !checkTargetScope(url, { ...policy, scopeAllow: [] }).allowed)) throw new Error('SCOPE_EXCLUDED');
    }
    if (closed) throw new Error('Execution ended');
    return { url, host, address: addresses[0].address, family: addresses[0].family, port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)) };
  }
  const server = http.createServer({ maxHeaderSize: 16384 }, async (req, res) => {
    if (req.headers['proxy-authorization'] !== authorization) { res.writeHead(407); res.end(); return; }
    try {
      const target = await destination(req.url);
      if (target.url.protocol !== 'http:') throw new Error('Use CONNECT for HTTPS');
      if (req.destroyed || closed) return;
      const headers = { ...req.headers, host: target.url.host };
      delete headers['proxy-authorization'];
      delete headers['proxy-connection'];
      const upstream = http.request({ hostname: target.address, family: target.family, port: target.port, path: target.url.pathname + target.url.search, method: req.method, headers, agent: false }, response => {
        res.writeHead(response.statusCode || 502, response.headers);
        response.pipe(res);
      });
      upstream.on('socket', track);
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
    } catch { res.writeHead(403); res.end('Destination denied by execution scope.'); }
  });
  server.on('connection', track);
  server.on('clientError', (_err, socket) => socket.destroy());
  server.on('connect', async (req, socket, head) => {
    if (req.headers['proxy-authorization'] !== authorization) { socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nConnection: close\r\n\r\n'); return; }
    try {
      // CONNECT accepts only an authority, never a URL/path or userinfo.
      if (!/^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9._-]+):[0-9]{1,5}$/.test(req.url || '')) throw new Error('Invalid CONNECT authority');
      const target = await destination(`https://${req.url}`);
      if (socket.destroyed || closed) return;
      const upstream = track(net.connect({ host: target.address, family: target.family, port: target.port }));
      upstream.on('error', () => socket.destroy());
      socket.on('error', () => upstream.destroy());
      socket.on('close', () => upstream.destroy());
      upstream.on('connect', () => {
        if (socket.destroyed) { upstream.destroy(); return; }
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        socket.pipe(upstream); upstream.pipe(socket);
      });
    } catch { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); }
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 60_000;
  server.maxConnections = 64;
  server.maxRequestsPerSocket = 64;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath || { host: '127.0.0.1', port: 0 }, resolve);
  });
  if (socketPath) await chmod(socketPath, 0o600);
  const port = socketPath ? null : server.address().port;
  const proxyUrl = new URL('http://127.0.0.1');
  proxyUrl.port = String(port || 0);
  proxyUrl.username = 'g0d'; proxyUrl.password = token;
  return {
    port, socketPath, token,
    env: port ? proxyEnvironment(proxyUrl.href) : {},
    async close() {
      closed = true;
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
