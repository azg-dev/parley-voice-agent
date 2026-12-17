import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const HOST = '127.0.0.1';
const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const ROUTES = Object.freeze({
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/ui.js': ['ui.js', 'text/javascript; charset=utf-8'],
  '/capture.js': ['capture.js', 'text/javascript; charset=utf-8'],
  '/duplex.js': ['duplex.js', 'text/javascript; charset=utf-8'],
  '/pcm.js': ['pcm.js', 'text/javascript; charset=utf-8'],
});
const ENDPOINT = '/proxy/realtime';

// The command-line entry point uses fixed ports. Port overrides are for isolated local tests only.
export const createBridge = ({ backendPort = 8795 } = {}) => {
  const address = () => `${HOST}:${server.address()?.port}`;
  const origin = () => `http://${address()}`;
  const connections = new Set();
  const acceptHost = req => req.headers.host === address();
  const acceptOrigin = req => req.headers.origin === origin();
  const responseHeaders = () => ({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; connect-src ws://${address()}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  });
  const server = createServer({ maxHeaderSize: 8192 }, async (req, res) => {
    const send = (code, data, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { ...responseHeaders(), 'Content-Type': type });
      res.end(data);
    };
    if (!acceptHost(req) || (req.headers.origin && !acceptOrigin(req))) return send(403, 'Local origin required');
    if (req.method !== 'GET') return send(405, 'GET required');
    if (!Object.hasOwn(ROUTES, req.url)) return send(404, 'Not found');
    const [name, type] = ROUTES[req.url];
    try { send(200, await readFile(new URL(`./public/${name}`, import.meta.url)), type); }
    catch { send(500, 'App asset missing'); }
  });
  server.on('upgrade', (req, socket, head) => {
    const reject = (code, phrase) => socket.end(`HTTP/1.1 ${code} ${phrase}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    if (!acceptHost(req) || !acceptOrigin(req)) return reject(403, 'Forbidden');
    if (req.url !== ENDPOINT || req.method !== 'GET') return reject(404, 'Not Found');
    const key = req.headers['sec-websocket-key'];
    if (req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || !/^[A-Za-z0-9+/]{22}==$/.test(key ?? '')) return reject(400, 'Bad Request');
    if (connections.size >= 2) return reject(429, 'Too Many Requests');
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.pause();
    const upstream = request({ host: HOST, port: backendPort, path: '/v1/realtime', method: 'GET', headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13',
    } });
    socket.once('close', () => upstream.destroy());
    upstream.setTimeout(5000, () => upstream.destroy(new Error('Backend timeout')));
    upstream.once('error', () => { if (!socket.destroyed) reject(502, 'Bad Gateway'); });
    upstream.once('response', res => { res.destroy(); if (!socket.destroyed) reject(502, 'Bad Gateway'); });
    upstream.once('upgrade', (res, backend, backendHead) => {
      const expected = createHash('sha1').update(key + MAGIC).digest('base64');
      if (socket.destroyed || res.headers['sec-websocket-accept'] !== expected || res.headers['sec-websocket-extensions'] || res.headers['sec-websocket-protocol']) {
        backend.destroy();
        if (!socket.destroyed) reject(502, 'Bad Gateway');
        return;
      }
      backend.setTimeout(0);
      backend.on('error', () => socket.destroy());
      backend.on('close', () => socket.destroy());
      socket.once('close', () => backend.destroy());
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${expected}\r\n\r\n`);
      if (backendHead.length) socket.write(backendHead);
      if (head.length) backend.write(head);
      socket.pipe(backend).pipe(socket);
    });
    upstream.end();
  });
  return server;
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createBridge().listen(5180, HOST, () => console.log(`Parley Voice (local only): http://${HOST}:5180`));
}
