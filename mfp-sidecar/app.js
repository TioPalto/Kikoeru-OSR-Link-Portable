const childProcess = require('child_process');
const express = require('express');
const bodyParser = require('body-parser');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const mfpLinkRouter = require('./routes/mfp-link');
const mfpLink = require('./mfpLink/service');

const appRoot = path.resolve(__dirname, '..');
const kikoeruExe = path.join(appRoot, 'kikoeru-express.exe');
const upstreamHost = '127.0.0.1';
const upstreamPort = Number(process.env.KIKOERU_UPSTREAM_PORT || 8891);
const listenPort = Number(process.env.PORT || 8888);
function isPrivateLanAddress(address) {
  const parts = String(address || '').split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isMisleadingAddress(address) {
  const parts = String(address || '').split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return true;
  const [a, b] = parts;
  return a === 0
    || a === 127
    || a >= 224
    || (a === 169 && b === 254)
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 192 && b === 0)
    || (a === 192 && b === 2)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51)
    || (a === 203 && b === 0);
}

function scoreNetworkInterface(name, address) {
  const lowerName = String(name || '').toLowerCase();
  const virtualNamePenalty = /(virtual|vmware|hyper-v|vethernet|virtualbox|wsl|vpn|tap|tun|clash|mihomo|tailscale|zerotier|npcap|loopback)/.test(lowerName) ? -100 : 0;
  if (isMisleadingAddress(address)) return -1000;
  if (/^192\.168\./.test(address)) return 300 + virtualNamePenalty;
  if (/^10\./.test(address)) return 250 + virtualNamePenalty;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) return 240 + virtualNamePenalty;
  if (isPrivateLanAddress(address)) return 200 + virtualNamePenalty;
  return 10 + virtualNamePenalty;
}

function getDefaultPublicHost() {
  const candidates = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const item of interfaces[name] || []) {
      if (!item || item.family !== 'IPv4' || item.internal) continue;
      const score = scoreNetworkInterface(name, item.address);
      if (score > 0) candidates.push({ name, address: item.address, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.length ? candidates[0].address : 'localhost';
}
const publicHost = process.env.KIKOERU_PUBLIC_HOST || getDefaultPublicHost();
const shouldOpenBrowser = process.env.OPEN_BROWSER !== '0';
const injectedScript = '<script src="/static/mfp-link/player-link.js?v=workid-fallback-20260705" defer></script>';


function openBrowser(url) {
  if (!shouldOpenBrowser) return;
  const child = childProcess.spawn('cmd', ['/c', 'start', '', url], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore'
  });
  child.unref();
}
function startKikoeru() {
  if (!fs.existsSync(kikoeruExe)) {
    console.error('[sidecar] kikoeru-express.exe not found:', kikoeruExe);
    return null;
  }
  const child = childProcess.spawn(kikoeruExe, [], {
    cwd: appRoot,
    env: Object.assign({}, process.env, { PORT: String(upstreamPort) }),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (chunk) => process.stdout.write('[kikoeru] ' + chunk.toString()));
  child.stderr.on('data', (chunk) => process.stderr.write('[kikoeru] ' + chunk.toString()));
  child.on('exit', (code, signal) => console.log('[sidecar] kikoeru exited', { code, signal }));
  process.on('exit', () => {
    try { child.kill(); } catch (err) {}
  });
  return child;
}

function injectHtml(buffer, headers) {
  const contentType = String(headers['content-type'] || '');
  if (!contentType.includes('text/html')) return buffer;
  let html = buffer.toString('utf8');
  if (html.includes('/static/mfp-link/player-link.js')) return buffer;
  html = html.includes('</body>') ? html.replace('</body>', injectedScript + '</body>') : html + injectedScript;
  return Buffer.from(html, 'utf8');
}

function proxyRequest(req, res) {
  const headers = Object.assign({}, req.headers, {
    host: `${upstreamHost}:${upstreamPort}`,
    'accept-encoding': 'identity'
  });
  const options = {
    hostname: upstreamHost,
    port: upstreamPort,
    method: req.method,
    path: req.originalUrl || req.url,
    headers
  };

  const upstreamReq = http.request(options, (upstreamRes) => {
    const contentType = String(upstreamRes.headers['content-type'] || '');
    if (req.method === 'GET' && contentType.includes('text/html')) {
      const chunks = [];
      upstreamRes.on('data', (chunk) => chunks.push(chunk));
      upstreamRes.on('end', () => {
        const body = injectHtml(Buffer.concat(chunks), upstreamRes.headers);
        const responseHeaders = Object.assign({}, upstreamRes.headers);
        delete responseHeaders['content-length'];
        delete responseHeaders['content-encoding'];
        responseHeaders['cache-control'] = 'no-store';
        res.writeHead(upstreamRes.statusCode || 200, responseHeaders);
        res.end(body);
      });
      return;
    }
    res.writeHead(upstreamRes.statusCode || 200, upstreamRes.headers);
    upstreamRes.pipe(res);
  });

  upstreamReq.on('error', (err) => {
    res.statusCode = 502;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.end('Kikoeru upstream is not ready: ' + err.message);
  });
  req.pipe(upstreamReq);
}

const app = express();
app.use('/api/mfp-link', bodyParser.json({ limit: '2mb' }), mfpLinkRouter);
app.use('/admin/mfp-link-standalone', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'static', 'mfp-link', 'index.html'));
});
app.use('/static/mfp-link', express.static(path.join(__dirname, 'static', 'mfp-link'), {
  setHeaders: (res) => res.set('Cache-Control', 'no-store')
}));
app.use(proxyRequest);

const server = http.createServer(app);
server.on('upgrade', (req, socket, head) => {
  const upstream = http.request({
    hostname: upstreamHost,
    port: upstreamPort,
    path: req.url,
    method: req.method,
    headers: Object.assign({}, req.headers, { host: `${upstreamHost}:${upstreamPort}` })
  });
  upstream.on('upgrade', (res, upstreamSocket, upstreamHead) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n');
    Object.keys(res.headers).forEach((name) => socket.write(name + ': ' + res.headers[name] + '\r\n'));
    socket.write('\r\n');
    if (upstreamHead && upstreamHead.length) socket.write(upstreamHead);
    if (head && head.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });
  upstream.on('error', () => socket.destroy());
  upstream.end();
});

startKikoeru();
mfpLink.startLoop();
server.listen(listenPort, '0.0.0.0', () => {
  const mediaUrl = `http://${publicHost}:${listenPort}`;
  const linkUrl = `http://${publicHost}:${listenPort}/admin/mfp-link-standalone`;
  console.log(`[sidecar] listening on http://localhost:${listenPort}`);
  console.log(`[sidecar] proxying official Kikoeru on http://${upstreamHost}:${upstreamPort}`);
  console.log(`[sidecar] 媒体管理界面: ${mediaUrl}`);
  console.log(`[sidecar] OSR Link 控制台: ${linkUrl}`);
  openBrowser(mediaUrl);
  setTimeout(() => openBrowser(linkUrl), 800);
});