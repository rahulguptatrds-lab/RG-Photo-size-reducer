const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const port = Number(process.env.PORT || 8765);
const publicUrl = new URL(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`);
if (!['http:', 'https:'].includes(publicUrl.protocol)) throw Error('PUBLIC_URL must be an HTTP or HTTPS URL.');
const origin = publicUrl.origin;
const sessions = new Map(), uploads = new Map(), rates = new Map();
const maxFile = 15 * 1024 * 1024, maxStored = 64 * 1024 * 1024, ttl = 15 * 60 * 1000;
let stored = 0, activeUploads = 0;
const token = () => crypto.randomBytes(24).toString('hex');
function reply(res, code, body = '', headers = {}) {
  res.writeHead(code, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', ...headers });
  res.end(body);
}
function cleanup() {
  const now = Date.now();
  for (const [key, s] of sessions) if (s.expires < now) { stored -= s.data ? s.data.length : 0; sessions.delete(key); uploads.delete(s.upload); }
  for (const [key, r] of rates) if (r.until < now) rates.delete(key);
}
function allowedRate(req) {
  // The socket address is intentionally used without trusting forwarded headers.
  const key = req.socket.remoteAddress, now = Date.now();
  let r = rates.get(key);
  if (!r || r.until < now) { if (rates.size >= 10000) return false; r = { count: 0, until: now + 60000 }; rates.set(key, r); }
  return ++r.count <= 30;
}
function valid(b, type) {
  if (type === 'image/jpeg') return b.length > 3 && b[0] === 255 && b[1] === 216 && b[2] === 255;
  if (type === 'image/png') return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  return type === 'image/webp' && b.length > 12 && b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WEBP';
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, origin), route = url.pathname;
  if (req.method === 'GET' && (route === '/' || route === '/send')) {
    try { return reply(res, 200, fs.readFileSync(path.join(__dirname, route === '/' ? 'index.html' : 'phone.html')), { 'Content-Type': 'text/html; charset=utf-8' }); }
    catch { return reply(res, 500, 'Page unavailable.'); }
  }
  if (req.method === 'POST' && req.headers.origin && req.headers.origin !== origin) return reply(res, 403, 'Invalid origin.');
  if (req.method === 'POST' && route === '/api/session') {
    cleanup();
    if (!allowedRate(req) || sessions.size >= 200) return reply(res, 429, 'Too many links. Try again later.');
    const read = token(), upload = token();
    sessions.set(read, { upload, expires: Date.now() + ttl }); uploads.set(upload, read);
    return reply(res, 200, JSON.stringify({ token: read, url: origin + '/send?token=' + upload }), { 'Content-Type': 'application/json' });
  }
  const match = route.match(/^\/api\/(photo|upload)\/([a-f0-9]{48})$/);
  if (!match) return reply(res, 404, 'Not found.');
  const action = match[1], key = match[2];
  const s = sessions.get(action === 'photo' ? key : uploads.get(key));
  if (!s || s.expires < Date.now()) return reply(res, 410, 'This link has expired.');
  if (action === 'photo' && req.method === 'GET') {
    if (!s.data) return reply(res, 204);
    sessions.delete(key); uploads.delete(s.upload); stored -= s.data.length;
    return reply(res, 200, s.data, { 'Content-Type': s.type, 'X-Photo-Name': s.name });
  }
  if (action === 'upload' && req.method === 'POST') {
    const type = (req.headers['content-type'] || '').split(';')[0], length = Number(req.headers['content-length']);
    if (!['image/jpeg','image/png','image/webp'].includes(type)) return reply(res, 415, 'Choose a JPG, PNG or WebP photo.');
    if (!Number.isSafeInteger(length) || length < 1 || length > maxFile) return reply(res, 413, 'Photo must be under 15 MB.');
    if (s.data || s.uploading) return reply(res, 409, 'This link has already received a photo.');
    if (activeUploads >= 3 || stored + (activeUploads + 1) * maxFile > maxStored) return reply(res, 503, 'Upload service busy. Try again shortly.');
    activeUploads++; s.uploading = true; let total = 0, done = false; const chunks = [];
    function finish() { if (!done) { done = true; activeUploads--; s.uploading = false; } }
    req.on('aborted', finish); req.on('error', finish);
    req.on('data', chunk => { total += chunk.length; if (total <= maxFile) chunks.push(chunk); });
    req.on('end', () => {
      finish();
      if (total !== length || total > maxFile) return reply(res, 413, 'Invalid photo size.');
      if (s.expires < Date.now() || !uploads.has(key)) return reply(res, 410, 'This link has expired.');
      const data = Buffer.concat(chunks);
      if (!valid(data, type)) return reply(res, 400, 'Invalid image file.');
      let name = 'phone-photo';
      try { name = decodeURIComponent(req.headers['x-photo-name'] || name).slice(0, 180); } catch {}
      Object.assign(s, { data, type, name: encodeURIComponent(name) }); stored += data.length;
      reply(res, 200, 'Photo sent.');
    });
    return;
  }
  return reply(res, 405, 'Method not allowed.');
});
setInterval(cleanup, 60000).unref();
server.listen(port, '0.0.0.0', () => console.log('RG Photo Size Reducer listening on port ' + port + '. Public URL: ' + origin));
