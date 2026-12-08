import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createExecutionProxy, executionNetworkPolicy } from '../src/execution-network.mjs';

test('network policy snapshots scope and gives Airgap precedence over execution grants', () => {
  const privacy = { scopeAllow: ['example.com'], scopeDeny: [] };
  const scoped = executionNetworkPolicy({ network: true }, privacy);
  privacy.scopeAllow.length = 0;
  assert.deepEqual(scoped.scopeAllow, ['example.com']);
  assert.equal(executionNetworkPolicy({ network: true }, { localOnly: true }).mode, 'offline');
  assert.equal(executionNetworkPolicy({ network: false }, privacy).mode, 'offline');
  assert.equal(executionNetworkPolicy({ network: true }, privacy).mode, 'unrestricted');
});

test('private proxy enforces authentication, DNS/IP exclusions and CONNECT scope', async t => {
  let hits = 0;
  const origin = http.createServer((req, res) => {
    hits++;
    assert.equal(req.headers['proxy-authorization'], undefined, 'Proxy credentials must not reach the destination');
    res.end('TUNNEL_RECEIPT');
  });
  await new Promise(resolve => origin.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => origin.close(resolve)));
  const authority = `127.0.0.1:${origin.address().port}`;
  const proxy = await createExecutionProxy({ scopeAllow: ['127.0.0.1'], scopeDeny: [] });
  t.after(() => proxy.close());
  const authorization = `Basic ${Buffer.from(`g0d:${proxy.token}`).toString('base64')}`;
  const request = (target, auth = authorization, instance = proxy) => new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: instance.port, path: target, headers: { 'proxy-authorization': auth } }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
  });
  assert.equal(await request(`http://${authority}/`, 'invalid'), 407);
  assert.equal(await request(`http://${authority}/`), 200);
  assert.equal(await request('http://excluded.invalid/'), 403);
  const tunnel = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: proxy.port, method: 'CONNECT', path: authority, headers: { 'proxy-authorization': authorization } });
    req.on('error', reject);
    req.on('connect', (res, socket) => {
      assert.equal(res.statusCode, 200);
      let data = '';
      socket.setEncoding('utf8'); socket.on('data', chunk => { data += chunk; });
      socket.on('error', reject); socket.on('end', () => { socket.destroy(); resolve(data); });
      socket.write(`GET / HTTP/1.1\r\nHost: ${authority}\r\nConnection: close\r\n\r\n`);
    });
    req.end();
  });
  assert.match(tunnel, /TUNNEL_RECEIPT/);
  const excluded = await createExecutionProxy({ scopeAllow: [], scopeDeny: ['127.0.0.1'] });
  t.after(() => excluded.close());
  const excludedAuth = `Basic ${Buffer.from(`g0d:${excluded.token}`).toString('base64')}`;
  assert.equal(await request(`http://localhost:${origin.address().port}/`, excludedAuth, excluded), 403, 'DNS resolution cannot evade excluded IPs');
  assert.equal(await request(`http://[::ffff:127.0.0.1]:${origin.address().port}/`, excludedAuth, excluded), 403, 'Mapped IPv6 cannot evade IPv4 exclusions');
  const deniedTunnel = await new Promise((resolve, reject) => {
    const socket = net.connect(proxy.port, '127.0.0.1', () => socket.write(`CONNECT excluded.invalid:443 HTTP/1.1\r\nHost: excluded.invalid\r\nProxy-Authorization: ${authorization}\r\n\r\n`));
    let data = ''; socket.on('data', chunk => { data += chunk; }); socket.on('error', reject);
    socket.on('end', () => { socket.destroy(); resolve(data); });
  });
  assert.match(deniedTunnel, /403 Forbidden/);
  assert.equal(hits, 2, 'Only the approved HTTP and CONNECT requests reach the origin');
});
