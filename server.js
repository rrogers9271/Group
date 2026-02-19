/**
 * SkyView UAS – Local Web Server
 * ─────────────────────────────────────────────────────────────
 * • Serves the static public website
 * • Saves intake form submissions as JSON
 * • Admin file-delivery portal  →  /admin  (password protected)
 * • Client download portal       →  /portal.html?token=<token>
 *
 * Requirements: Node.js 18+  (zero npm dependencies)
 *
 * Usage:
 *   node server.js
 *   node server.js --port 8080
 */

const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

// ── Paths ────────────────────────────────────────────────────
const PORT        = process.argv.includes('--port')
  ? parseInt(process.argv[process.argv.indexOf('--port') + 1], 10)
  : 3000;

const PUBLIC_DIR  = path.join(__dirname, 'public');
const SUBMIT_DIR  = path.join(__dirname, 'submissions');
const DELIVER_DIR = path.join(__dirname, 'deliveries');
const CONFIG_FILE = path.join(__dirname, 'skyview.config.json');

[SUBMIT_DIR, DELIVER_DIR].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

// ── Config / Admin credentials ───────────────────────────────
let CONFIG = { adminUser: 'admin', adminPassword: 'changeme' };

if (fs.existsSync(CONFIG_FILE)) {
  try { CONFIG = { ...CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) }; }
  catch { console.warn('[config] Could not parse skyview.config.json – using defaults.'); }
} else {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(CONFIG, null, 2));
  console.warn('\n  !! Created skyview.config.json with a default password.');
  console.warn('     Open that file and change adminPassword before going live!\n');
}

if (CONFIG.adminPassword === 'changeme') {
  console.warn('  !! WARNING: Admin password is still "changeme". Change it in skyview.config.json!');
}

// ── MIME types ────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css' : 'text/css',
  '.js'  : 'text/javascript',
  '.json': 'application/json',
  '.png' : 'image/png',
  '.jpg' : 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif' : 'image/gif',
  '.webp': 'image/webp',
  '.svg' : 'image/svg+xml',
  '.ico' : 'image/x-icon',
  '.pdf' : 'application/pdf',
  '.zip' : 'application/zip',
  '.tif' : 'image/tiff',
  '.tiff': 'image/tiff',
  '.kmz' : 'application/vnd.google-earth.kmz',
  '.kml' : 'application/vnd.google-earth.kml+xml',
  '.las' : 'application/octet-stream',
  '.laz' : 'application/octet-stream',
  '.obj' : 'model/obj',
  '.mp4' : 'video/mp4',
  '.mov' : 'video/quicktime',
  '.csv' : 'text/csv',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

// ════════════════════════════════════════════════════════════
//  AUTH
// ════════════════════════════════════════════════════════════
function checkAuth(req) {
  const header = req.headers['authorization'] || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const colon   = decoded.indexOf(':');
  if (colon === -1) return false;
  const userBuf = Buffer.from(decoded.slice(0, colon).padEnd(64));
  const passBuf = Buffer.from(decoded.slice(colon + 1).padEnd(64));
  const cfgUser = Buffer.from(CONFIG.adminUser.padEnd(64));
  const cfgPass = Buffer.from(CONFIG.adminPassword.padEnd(64));
  // Constant-time compare to avoid timing attacks
  return crypto.timingSafeEqual(userBuf, cfgUser) &&
         crypto.timingSafeEqual(passBuf, cfgPass);
}

function requireAuth(req, res) {
  if (checkAuth(req)) return true;
  res.writeHead(401, {
    'WWW-Authenticate': 'Basic realm="SkyView UAS Admin", charset="UTF-8"',
    'Content-Type': 'text/plain',
  });
  res.end('401 Unauthorized – enter admin credentials');
  return false;
}

// ════════════════════════════════════════════════════════════
//  MULTIPART PARSER  (buffer-based, max 1 GB per request)
// ════════════════════════════════════════════════════════════
const MAX_UPLOAD = 1_073_741_824; // 1 GB

function indexOfBuf(hay, needle, offset = 0) {
  outer: for (let i = offset; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function parseMultipart(buffer, boundary) {
  const parts  = [];
  const delim  = Buffer.from('\r\n--' + boundary);
  const opener = Buffer.from('--' + boundary + '\r\n');

  let pos = indexOfBuf(buffer, opener);
  if (pos === -1) return parts;
  pos += opener.length;

  while (pos < buffer.length) {
    const headerEnd = indexOfBuf(buffer, Buffer.from('\r\n\r\n'), pos);
    if (headerEnd === -1) break;

    const headerText = buffer.slice(pos, headerEnd).toString('latin1');
    const headers    = {};
    headerText.split('\r\n').forEach(line => {
      const c = line.indexOf(':');
      if (c > -1) headers[line.slice(0, c).trim().toLowerCase()] = line.slice(c + 1).trim();
    });

    const bodyStart = headerEnd + 4;
    const delimPos  = indexOfBuf(buffer, delim, bodyStart);
    if (delimPos === -1) break;

    const body = buffer.slice(bodyStart, delimPos);
    const cd   = headers['content-disposition'] || '';
    const nameM = cd.match(/\bname="([^"]+)"/);
    const fileM = cd.match(/\bfilename="([^"]+)"/i);

    if (nameM) {
      parts.push({
        fieldname  : nameM[1],
        filename   : fileM ? path.basename(fileM[1].replace(/\\/g, '/')) : null,
        contentType: headers['content-type'] || 'application/octet-stream',
        data       : body,
      });
    }

    pos = delimPos + delim.length;
    if (buffer.slice(pos, pos + 2).toString() === '--') break;
    pos += 2; // skip \r\n after delimiter
  }
  return parts;
}

function readMultipart(req) {
  return new Promise((resolve, reject) => {
    const ct = req.headers['content-type'] || '';
    const bm = ct.match(/boundary=([^\s;]+)/);
    if (!bm) { reject(new Error('No multipart boundary in Content-Type')); return; }
    const boundary = bm[1].replace(/^"|"$/g, '');

    const chunks = [];
    let total    = 0;

    req.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_UPLOAD) { req.destroy(); reject(new Error('Upload exceeds 1 GB limit')); return; }
      chunks.push(chunk);
    });
    req.on('end',   () => resolve(parseMultipart(Buffer.concat(chunks), boundary)));
    req.on('error', reject);
  });
}

// ════════════════════════════════════════════════════════════
//  HELPERS
// ════════════════════════════════════════════════════════════
function safeName(str, maxLen = 100) {
  return (str || '').replace(/[^a-z0-9._\- ]/gi, '_').trim().slice(0, maxLen) || 'unnamed';
}

function tokenDir(token) { return path.join(DELIVER_DIR, token); }
function metaFile(token) { return path.join(tokenDir(token), '.meta.json'); }

function readMeta(token) {
  try { return JSON.parse(fs.readFileSync(metaFile(token), 'utf8')); }
  catch { return null; }
}

function listProjects() {
  return fs.readdirSync(DELIVER_DIR)
    .filter(d => {
      try { return fs.statSync(path.join(DELIVER_DIR, d)).isDirectory(); }
      catch { return false; }
    })
    .map(token => {
      const meta  = readMeta(token) || { clientName: '?', projectName: '?', token };
      const files = fs.readdirSync(tokenDir(token)).filter(f => !f.startsWith('.'));
      return { ...meta, token, fileCount: files.length };
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 1_000_000) reject(new Error('Payload too large'));
    });
    req.on('end',   () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}

function serveStatic(res, filePath, forceDownload = false) {
  const stat = fs.statSync(filePath, { throwIfNoEntry: false });
  if (!stat) { res.writeHead(404, {'Content-Type':'text/plain'}); res.end('404 Not Found'); return; }

  const ext     = path.extname(filePath).toLowerCase();
  const mime    = MIME[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': mime, 'Content-Length': stat.size };
  if (forceDownload) headers['Content-Disposition'] = `attachment; filename="${encodeURIComponent(path.basename(filePath))}"`;

  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

function jsonOk(res, data)        { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(data)); }
function jsonErr(res, code, msg)  { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify({error: msg})); }

// ════════════════════════════════════════════════════════════
//  REQUEST HANDLER
// ════════════════════════════════════════════════════════════
const server = http.createServer(async (req, res) => {
  const method = req.method.toUpperCase();
  const url    = req.url.split('?')[0];

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  try {

    // ── POST /submit – intake form ────────────────────────────
    if (method === 'POST' && url === '/submit') {
      const payload = await readBody(req);
      if (typeof payload !== 'object' || Array.isArray(payload)) { jsonErr(res, 400, 'Invalid payload'); return; }
      const ts    = new Date().toISOString().replace(/[:.]/g, '-');
      const name  = (payload.clientName || 'unknown').replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
      const fname = `${ts}_${name}.json`;
      fs.writeFileSync(path.join(SUBMIT_DIR, fname), JSON.stringify(payload, null, 2));
      console.log(`[intake]  Saved → ${fname}`);
      jsonOk(res, { ok: true, file: fname });
      return;
    }

    // ── POST /api/projects – create project (admin) ───────────
    if (method === 'POST' && url === '/api/projects') {
      if (!requireAuth(req, res)) return;
      const body        = await readBody(req);
      const clientName  = safeName(body.clientName  || 'Client');
      const projectName = safeName(body.projectName || 'Project');
      const notes       = (body.notes || '').slice(0, 500);
      const token       = crypto.randomBytes(8).toString('hex');

      fs.mkdirSync(tokenDir(token), { recursive: true });
      fs.writeFileSync(metaFile(token), JSON.stringify(
        { token, clientName, projectName, notes, createdAt: new Date().toISOString() }, null, 2));
      console.log(`[project] Created ${token}  ${clientName} / ${projectName}`);
      jsonOk(res, { token, clientName, projectName });
      return;
    }

    // ── GET /api/projects – list all (admin) ──────────────────
    if (method === 'GET' && url === '/api/projects') {
      if (!requireAuth(req, res)) return;
      jsonOk(res, listProjects());
      return;
    }

    // ── POST /api/upload/:token – upload files (admin) ────────
    if (method === 'POST' && url.startsWith('/api/upload/')) {
      if (!requireAuth(req, res)) return;
      const token = url.split('/')[3];
      const dir   = tokenDir(token);
      if (!dir.startsWith(DELIVER_DIR) || !fs.existsSync(dir)) { jsonErr(res, 404, 'Project not found'); return; }

      const parts = await readMultipart(req);
      const saved = [];
      for (const part of parts) {
        if (!part.filename || part.data.length === 0) continue;
        const fname = part.filename;
        const dest  = path.join(dir, fname);
        if (!dest.startsWith(dir + path.sep)) continue; // block traversal
        fs.writeFileSync(dest, part.data);
        const mb = (part.data.length / 1_048_576).toFixed(2);
        console.log(`[upload]  ${token}/${fname}  (${mb} MB)`);
        saved.push({ name: fname, size: part.data.length });
      }
      jsonOk(res, { ok: true, saved });
      return;
    }

    // ── DELETE /api/files/:token/:filename (admin) ────────────
    if (method === 'DELETE' && url.startsWith('/api/files/')) {
      if (!requireAuth(req, res)) return;
      const parts  = url.split('/');           // ['','api','files',token,filename]
      const token  = parts[3];
      const fname  = decodeURIComponent(parts[4] || '');
      const fpath  = path.join(tokenDir(token), path.basename(fname));
      if (!fpath.startsWith(tokenDir(token) + path.sep)) { jsonErr(res, 403, 'Forbidden'); return; }
      if (!fs.existsSync(fpath)) { jsonErr(res, 404, 'File not found'); return; }
      fs.unlinkSync(fpath);
      console.log(`[delete]  ${token}/${fname}`);
      jsonOk(res, { ok: true });
      return;
    }

    // ── DELETE /api/projects/:token (admin) ───────────────────
    if (method === 'DELETE' && url.startsWith('/api/projects/')) {
      if (!requireAuth(req, res)) return;
      const token = url.split('/')[3];
      const dir   = tokenDir(token);
      if (!dir.startsWith(DELIVER_DIR + path.sep)) { jsonErr(res, 403, 'Forbidden'); return; }
      if (!fs.existsSync(dir)) { jsonErr(res, 404, 'Project not found'); return; }
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(`[delete]  Project ${token}`);
      jsonOk(res, { ok: true });
      return;
    }

    // ── GET /api/files/:token – public file listing ───────────
    if (method === 'GET' && url.startsWith('/api/files/')) {
      const token = url.split('/')[3];
      const dir   = tokenDir(token);
      if (!dir.startsWith(DELIVER_DIR + path.sep) || !fs.existsSync(dir)) {
        jsonErr(res, 404, 'Project not found'); return;
      }
      const meta  = readMeta(token) || {};
      const files = fs.readdirSync(dir)
        .filter(f => !f.startsWith('.'))
        .map(f => {
          const s = fs.statSync(path.join(dir, f));
          return { name: f, size: s.size, modified: s.mtime.toISOString() };
        });
      jsonOk(res, { projectName: meta.projectName, clientName: meta.clientName, files });
      return;
    }

    // ── GET /download/:token/:filename – file download (public)
    if (method === 'GET' && url.startsWith('/download/')) {
      const parts = url.split('/');
      const token = parts[2];
      const fname = decodeURIComponent(parts.slice(3).join('/'));
      const fpath = path.join(tokenDir(token), path.basename(fname));
      // Security: must stay inside project directory
      if (!fpath.startsWith(tokenDir(token) + path.sep) || !tokenDir(token).startsWith(DELIVER_DIR + path.sep)) {
        res.writeHead(403, {'Content-Type':'text/plain'}); res.end('403 Forbidden'); return;
      }
      if (!fs.existsSync(fpath)) { res.writeHead(404, {'Content-Type':'text/plain'}); res.end('404 Not Found'); return; }
      console.log(`[download] ${token}/${path.basename(fname)}`);
      serveStatic(res, fpath, true);
      return;
    }

    // ── GET /admin – admin dashboard (auth required) ──────────
    if (method === 'GET' && (url === '/admin' || url === '/admin.html')) {
      if (!requireAuth(req, res)) return;
      serveStatic(res, path.join(PUBLIC_DIR, 'admin.html'));
      return;
    }

    // ── GET static public files ───────────────────────────────
    if (method === 'GET') {
      const filePath = url === '/' ? '/index.html' : url;
      const resolved = path.resolve(PUBLIC_DIR, '.' + filePath);

      // Block path traversal and direct access to deliveries
      if (!resolved.startsWith(PUBLIC_DIR) || resolved.startsWith(DELIVER_DIR)) {
        res.writeHead(403, {'Content-Type':'text/plain'}); res.end('403 Forbidden'); return;
      }

      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        serveStatic(res, path.join(resolved, 'index.html')); return;
      }
      serveStatic(res, resolved);
      return;
    }

    res.writeHead(405, {'Content-Type':'text/plain'});
    res.end('405 Method Not Allowed');

  } catch (err) {
    console.error('[error]', err.message);
    if (!res.headersSent) jsonErr(res, 500, 'Internal server error');
  }
});

server.listen(PORT, () => {
  console.log('─────────────────────────────────────────');
  console.log('  SkyView UAS – Server running');
  console.log(`  Website:    http://localhost:${PORT}`);
  console.log(`  Admin:      http://localhost:${PORT}/admin`);
  console.log(`  Portal:     http://localhost:${PORT}/portal.html`);
  console.log('  Deliveries: ./deliveries/');
  console.log('  Press Ctrl+C to stop.');
  console.log('─────────────────────────────────────────');
});
