import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createBridge } from '../bridge.mjs';
import { resample, toBase64 } from '../public/pcm.js';

const HOST = '127.0.0.1';
const boot = async server => {
  server.listen(0, HOST);
  await once(server, 'listening');
  return server.address().port;
};

async function openUpgrade(port, { host = `${HOST}:${port}`, origin = `http://${HOST}:${port}`, path = '/proxy/realtime' } = {}) {
  const socket = createConnection(port, HOST);
  socket.setTimeout(3500, () => socket.destroy(new Error('fixture timeout')));
  socket.write([`GET ${path} HTTP/1.1`, `Host: ${host}`, ...(origin ? [`Origin: ${origin}`] : []), 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`, 'Cookie: demo=not-forwarded', 'Authorization: Bearer synthetic', '', ''].join('\r\n'));
  const [data] = await once(socket, 'data');
  return {socket, data: data.toString()};
}

test('public files have a local-only policy and there are no write or agent tool routes', async t => {
  const bridge = createBridge();
  const port = await boot(bridge);
  t.after(() => bridge.close());
  const base = `http://${HOST}:${port}`;
  const response = await fetch(base);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Start call/);
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(response.headers.get('content-security-policy'), new RegExp(`connect-src ws://127\\.0\\.0\\.1:${port};`));
  assert.equal((await fetch(base, {headers:{origin:'https://outside.invalid'}})).status, 403);
  assert.equal((await fetch(base, {method:'POST'})).status, 405);
  for (const path of ['/api/toolkit/call', '/api/mcp/call', '/api/settings', '/proxy/llm', '/package.json', '/proxy/realtime?untrusted=1']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
});

test('same-origin realtime upgrade uses only fixed backend path and drops ambient credentials', async t => {
  const backend = createServer();
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.destroy()); backend.close(); });
  let received;
  backend.on('upgrade', (req, socket) => {
    sockets.push(socket);
    received = {path: req.url, headers:req.headers};
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.once('data', data => socket.write(data));
  });
  const backendPort = await boot(backend);
  const bridge = createBridge({backendPort});
  const port = await boot(bridge);
  t.after(() => bridge.close());
  for (const options of [{host:'outside.invalid'}, {origin:'https://outside.invalid'}, {origin:null}]) {
    const declined = await openUpgrade(port, options);
    assert.match(declined.data, /403 Forbidden/);
    declined.socket.destroy();
  }
  const wrongPath = await openUpgrade(port, {path:'/proxy/realtime?redirect=1'});
  assert.match(wrongPath.data, /404 Not Found/);
  wrongPath.socket.destroy();
  assert.equal(received, undefined);
  const active = await openUpgrade(port);
  t.after(() => active.socket.destroy());
  assert.match(active.data, /101 Switching Protocols/);
  assert.equal(received.path, '/v1/realtime');
  for (const key of ['authorization','cookie','origin']) assert.equal(received.headers[key], undefined);
  const next = once(active.socket, 'data');
  active.socket.write('fixture-bytes');
  assert.equal(String((await next)[0]), 'fixture-bytes');
});

test('PCM helper preserves expected sample count and encodes 16-bit bytes', () => {
  assert.equal(resample(new Float32Array(1920), 48000, 24000).length, 960);
  assert.equal(toBase64(Uint8Array.from([0, 127, 255]).buffer), 'AH//');
});
